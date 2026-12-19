// Renders the "Tarn to Tide" film offline, one FilmClock frame at a time.
//
//   node tools/film.mjs capture [lake|shallows|beach ...] [options]
//   node tools/film.mjs cut [options]     main cut + teaser from the captured clips
//
// Capture options:
//   --out=<dir>        output folder (default: ./film-out, git-ignored)
//   --base=<url>       use an already running examples server instead of starting a private
//                      one (the private server has no HMR or file watching, so an edit
//                      elsewhere in the repo can never reload the page mid-film)
//   --quality=<tier>   low|medium|high|ultra (default ultra)
//   --renderer=webgl2  force WebGL2 instead of WebGPU
//   --frames=<n>       stop after n frames (default: when the film ends)
//   --review=<n>       keep a review PNG every n frames (default 60)
//   --hash             write a SHA-256 per frame (<clip>.hashes.json), for determinism checks
//   --no-video         skip the encode (useful with --hash)
//   --keep=<a,b,...>   also keep the PNGs of these frames
//
// Each frame: demo.step() advances the scene exactly 1/60 s and draws it, the page
// waits two animation frames, and the compositor frame is captured as PNG and piped
// straight into ffmpeg (H.264, CRF 16, yuv420p, +faststart). Wall-clock speed does
// not matter. On a scaled Windows display (e.g. 125 %) the compositor frame is
// captured at its native size (the Ultra canvas, 2400x1350) and ffmpeg downsamples it to
// 1920x1080 with Lanczos, a clean supersample. The film ends when the camera has been
// still for --hold frames.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const args = process.argv.slice(2);
const mode = args[0];
const opt = (name, fallback) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const flag = (name) => args.includes(`--${name}`);
const out = resolve(opt("out", "film-out"));
let base = opt("base", "");
const ffmpeg = opt("ffmpeg", "ffmpeg");
mkdirSync(out, { recursive: true });

// Story order. `hold` is how long the still camera is kept at the end of each film.
const clips = {
  lake: { file: "tarn-1-lake", path: "demos/tarn/lake/", hold: 90 },
  shallows: { file: "tarn-2-shallows", path: "demos/tarn/shallows/", hold: 180 },
  beach: { file: "tarn-3-beach", path: "demos/tarn/beach/", hold: 330 },
};

function run(cmd, list, input) {
  return new Promise((ok, fail) => {
    const child = spawn(cmd, list, { stdio: [input ? "pipe" : "ignore", "inherit", "inherit"] });
    child.on("error", fail);
    child.on("exit", (code) => (code ? fail(Error(`${cmd} exited ${code}`)) : ok()));
    if (input) input(child.stdin);
  });
}

async function capture(names) {
  const quality = opt("quality", "ultra");
  const review = Number(opt("review", 60));
  const keep = opt("keep", "").split(",").filter(Boolean).map(Number);
  const limit = Number(opt("frames", Number.POSITIVE_INFINITY));
  const renderer = opt("renderer", "");
  const server = base
    ? null
    : await createServer({
        root: resolve("examples"),
        resolve: { dedupe: ["three"] },
        envDir: false,
        configFile: false,
        logLevel: "warn",
        server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
      });
  if (server) {
    await server.listen();
    base = server.resolvedUrls.local[0].replace(/\/$/, "");
  }
  // A fresh browser per clip: nothing left on the GPU by an earlier scene can leak in.
  const launch = () =>
    chromium.launchPersistentContext("", {
      channel: "chrome",
      headless: false,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
      args: [
        "--force_high_performance_gpu",
        "--enable-unsafe-webgpu",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
        "--disable-backgrounding-occluded-windows",
      ],
      ignoreDefaultArgs: ["--enable-automation"],
    });
  let browser;
  try {
    for (const name of names) {
      const clip = clips[name];
      if (!clip) throw Error(`Unknown clip ${name}`);
      await browser?.close();
      browser = await launch();
      const hold = Number(opt("hold", clip.hold));
      const page = browser.pages()[0] ?? (await browser.newPage());
      page.removeAllListeners("console");
      page.on("console", (m) => {
        if (m.type() === "error") console.log("console:", m.text().slice(0, 200));
      });
      page.on("pageerror", (e) => console.log("pageerror:", e.message));
      const query = `?film&fixed&probe&clean&quality=${quality}${renderer ? `&renderer=${renderer}` : ""}`;
      await page.goto(`${base}/${clip.path}${query}`);
      await page.waitForFunction(
        () => window.demo && !document.querySelector("output")?.textContent?.includes("Preparing"),
        null,
        { timeout: 180000 },
      );
      const info = await page.evaluate(async () => {
        const adapter = await navigator.gpu?.requestAdapter({
          powerPreference: "high-performance",
        });
        const a = adapter?.info;
        return {
          status: document.querySelector("output")?.textContent,
          gpu: a ? `${a.vendor} ${a.architecture} ${a.description}`.trim() : "no WebGPU adapter",
          canvas: [
            document.querySelector("canvas")?.width,
            document.querySelector("canvas")?.height,
          ],
          css: [innerWidth, innerHeight, devicePixelRatio],
        };
      });
      console.log(name, JSON.stringify(info));
      if (!renderer && !info.status?.includes("WebGPU")) throw Error("WebGPU did not start");
      const cdp = await page.context().newCDPSession(page);
      const encode = !flag("no-video");
      const video = join(out, `${clip.file}.mp4`);
      let stdin;
      const encoding = encode
        ? run(
            ffmpeg,
            [
              ...["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", "60"],
              ...["-c:v", "png", "-i", "-", "-vf", "scale=1920:1080:flags=lanczos"],
              ...["-c:v", "libx264", "-preset", "slow", "-crf", "16"],
              ...["-pix_fmt", "yuv420p", "-movflags", "+faststart", "-r", "60", video],
            ],
            (s) => {
              stdin = s;
            },
          )
        : Promise.resolve();
      const hashes = [];
      const titles = [];
      const started = Date.now();
      let still = 0,
        last = "",
        title = "",
        frame = 0;
      // The page loads on frame 1 already drawn; every captured frame is one more step.
      while (frame < limit) {
        const state = await page.evaluate(async () => {
          const { demo } = window;
          if (!demo) throw Error("The demo page reloaded mid-film");
          if (demo.clock.frame > 1 || window.filmStarted) demo.step();
          window.filmStarted = true;
          // Let the GPU finish and any ripple readback (mapAsync) land before the next
          // step, so every step sees the same CPU data however slow the frame was.
          await demo.renderer.backend?.device?.queue.onSubmittedWorkDone();
          for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const c = demo.camera;
          return {
            frame: demo.clock.frame,
            pose: [...c.position.toArray(), ...c.quaternion.toArray(), c.fov]
              .map((v) => v.toFixed(4))
              .join(),
            title: document.querySelector("aside h1")?.textContent ?? "",
          };
        });
        const { data } = await cdp.send("Page.captureScreenshot", {
          format: "png",
          optimizeForSpeed: true,
        });
        const png = Buffer.from(data, "base64");
        if (encode && !stdin.write(png)) await new Promise((r) => stdin.once("drain", r));
        if (flag("hash")) hashes.push(createHash("sha256").update(png).digest("hex").slice(0, 16));
        if (frame % review === 0 || keep.includes(frame))
          writeFileSync(join(out, `${clip.file}-${String(frame).padStart(5, "0")}.png`), png);
        if (state.title !== title) {
          titles.push({ frame, title: state.title });
          title = state.title;
        }
        still = state.pose === last ? still + 1 : 0;
        last = state.pose;
        frame++;
        if (frame % 300 === 0)
          console.log(
            `${name} ${frame} frames, ${((Date.now() - started) / frame).toFixed(0)} ms/frame`,
          );
        if (still >= hold) break;
      }
      stdin?.end();
      await encoding;
      const seconds = (Date.now() - started) / 1000;
      const meta = { name, frames: frame, quality, ...info, titles, seconds: Math.round(seconds) };
      writeFileSync(join(out, `${clip.file}.json`), JSON.stringify(meta, null, 2));
      if (flag("hash"))
        writeFileSync(join(out, `${clip.file}.hashes.json`), JSON.stringify(hashes));
      console.log(
        `${name}: ${frame} frames (${(frame / 60).toFixed(2)} s) in ${seconds.toFixed(0)} s`,
      );
      await cdp.detach();
    }
  } finally {
    await browser?.close();
    await server?.close();
  }
}

// Title cards are rendered from HTML into transparent PNGs, then laid over the footage.
async function cards(list) {
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  const style = `body{margin:0;width:1920px;height:1080px;display:flex;flex-direction:column;
    justify-content:var(--at,center);align-items:var(--x,center);padding:var(--pad,0);box-sizing:border-box;
    background:transparent;color:#fffdf4;font-family:Georgia,"Times New Roman",serif;
    text-shadow:0 2px 18px #0008,0 0 3px #0006}
    h1{font-weight:400;margin:0;font-size:var(--size,120px);letter-spacing:.02em}
    p{margin:.5em 0 0;font:var(--sub,34px) system-ui,sans-serif;letter-spacing:.14em;color:#ffe9b8}
    small{font:22px system-ui,sans-serif;letter-spacing:.32em;color:#ffe4a7;margin-bottom:10px}`;
  for (const card of list) {
    await page.setContent(
      `<style>${style}</style><body style="${card.css ?? ""}">${card.html}</body>`,
    );
    await page.screenshot({ path: join(out, `card-${card.id}.png`), omitBackground: true });
  }
  await browser.close();
}

const probe = (file) =>
  new Promise((ok, fail) => {
    const child = spawn("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "csv=p=0",
      file,
    ]);
    let text = "";
    child.stdout.on("data", (d) => {
      text += d;
    });
    child.on("exit", (code) => (code ? fail(Error(`ffprobe ${file}`)) : ok(Number(text))));
  });

async function cut() {
  const fade = Number(opt("fade", 0.8));
  const meta = Object.fromEntries(
    Object.values(clips).map((c) => [
      c.file,
      JSON.parse(readFileSync(join(out, `${c.file}.json`), "utf8")),
    ]),
  );
  for (const c of Object.values(clips))
    if (!existsSync(join(out, `${c.file}.mp4`))) throw Error(`Capture ${c.file} first`);
  // Lower thirds sit on a soft shade so they read over bright sand and shallows.
  const lower =
    "--at:flex-end;--x:flex-start;--pad:0 0 110px 120px;--size:64px;" +
    "background:radial-gradient(ellipse 900px 300px at 300px 1000px,#0007,#0000)";
  const scenes = [...new Set(Object.values(meta).flatMap((m) => m.titles.map((t) => t.title)))];
  const id = (s) => s.toLowerCase().replace(/\W+/g, "-");
  await cards([
    {
      id: "open",
      html: "<h1>cozywater</h1><p>STYLIZED WATER FOR THREE.JS</p>",
      css: "--size:150px;--at:flex-start;--pad:170px 0 0",
    },
    ...scenes.map((s, i) => ({
      id: id(s),
      html: `<small>TARN TO TIDE &nbsp;/&nbsp; 0${i + 1}</small><h1>${s}</h1>`,
      css: lower,
    })),
    {
      id: "end",
      html: `<h1>cozywater</h1><p style="font-size:40px;letter-spacing:.06em;color:#fffdf4">github.com/LeanEntropy/cozywater</p>
        <p>THREE.JS &nbsp;·&nbsp; WEBGPU + WEBGL2 &nbsp;·&nbsp; MIT</p>
        <p style="font-size:20px;letter-spacing:.08em;color:#fffdf4b0;margin-top:2.2em">Rendered live in the browser with cozywater, frame by frame.</p>`,
      css: "--size:130px",
    },
  ]);

  // Main cut: the three films in story order with crossfades; cards over the footage.
  const files = Object.values(clips).map((c) => join(out, `${c.file}.mp4`));
  const lengths = await Promise.all(files.map(probe));
  const starts = [0];
  for (let i = 1; i < files.length; i++) starts[i] = starts[i - 1] + lengths[i - 1] - fade;
  const total = starts.at(-1) + lengths.at(-1);
  const overlays = [{ card: "open", from: 0.8, to: 5.6 }];
  Object.values(clips).forEach((c, i) => {
    for (const [k, t] of meta[c.file].titles.entries()) {
      const at = starts[i] + t.frame / 60 + (k === 0 ? (i === 0 ? 6.2 : 1.2) : 0.4);
      overlays.push({ card: id(t.title), from: at, to: at + 3.6 });
    }
  });
  const ending = 5;
  overlays.push({ card: "end", from: total - ending, to: total + 1 });
  // A lower third gives way before the next one fades in.
  overlays.sort((a, b) => a.from - b.from);
  for (let k = 1; k < overlays.length; k++)
    overlays[k - 1].to = Math.min(overlays[k - 1].to, overlays[k].from - 0.9);
  const shown = overlays.filter((o) => o.to - o.from >= 1.5);
  await assemble(
    "cozywater-tarn-to-tide.mp4",
    files.map((f) => ({ file: f })),
    fade,
    shown,
    { dim: [total - ending - 0.8, total - ending + 0.6, 0.45], fadeOut: 0.8 },
  );

  // Teaser (~15 s): the best moments, picked by eye from the contact sheets.
  const pick = JSON.parse(
    opt(
      "teaser",
      JSON.stringify([
        ["tarn-1-lake", 0.5, 3],
        ["tarn-1-lake", 21, 2.2],
        ["tarn-2-shallows", 1, 2.8],
        ["tarn-2-shallows", 7.5, 2.5],
        ["tarn-3-beach", 1.5, 2.5],
        ["tarn-3-beach", 20, 4.6],
      ]),
    ),
  );
  const teaser = pick.map(([file, from, length]) => ({
    file: join(out, `${file}.mp4`),
    from,
    length,
  }));
  const tFade = 0.5;
  const tTotal = teaser.reduce((s, p) => s + p.length, 0) - tFade * (teaser.length - 1);
  await assemble(
    "cozywater-teaser.mp4",
    teaser,
    tFade,
    [
      { card: "open", from: 0.3, to: 1.9 },
      { card: "end", from: tTotal - 3, to: tTotal + 1 },
    ],
    { dim: [tTotal - 3.6, tTotal - 2.8, 0.45], fadeOut: 0.6 },
  );
}

async function assemble(name, parts, fade, overlays, { dim, fadeOut }) {
  const inputs = [];
  const graph = [];
  const lengths = [];
  for (const [i, p] of parts.entries()) {
    if (p.from !== undefined) inputs.push("-ss", String(p.from), "-t", String(p.length));
    inputs.push("-i", p.file);
    lengths.push(p.length ?? (await probe(p.file)));
    graph.push(
      `[${i}:v]setpts=PTS-STARTPTS,fps=60,scale=1920:1080:flags=lanczos,format=yuv420p[v${i}]`,
    );
  }
  let prev = "v0",
    offset = 0;
  for (let i = 1; i < parts.length; i++) {
    offset += lengths[i - 1] - fade;
    graph.push(
      `[${prev}][v${i}]xfade=transition=fade:duration=${fade}:offset=${offset.toFixed(3)}[x${i}]`,
    );
    prev = `x${i}`;
  }
  const total = offset + lengths.at(-1);
  // Darken the end under the closing card. Every layer exists only for its own window,
  // so ffmpeg does not composite transparent frames for the whole film.
  const [d0, d1, amount] = dim;
  const layer = (label, from) => `setpts=PTS-STARTPTS+${from.toFixed(3)}/TB[${label}]`;
  graph.push(
    `color=c=black:s=1920x1080:r=60:d=${(total - d0).toFixed(3)},format=rgba,` +
      `colorchannelmixer=aa=${amount},fade=in:st=0:d=${(d1 - d0).toFixed(3)}:alpha=1,` +
      layer("shade", d0),
    `[${prev}][shade]overlay=0:0:eof_action=pass[base]`,
  );
  prev = "base";
  const first = parts.length;
  const f = 0.7;
  for (const [k, o] of overlays.entries()) {
    const to = Math.min(o.to, total);
    const span = to - o.from + f;
    inputs.push("-loop", "1", "-framerate", "60", "-t", span.toFixed(3));
    inputs.push("-i", join(out, `card-${o.card}.png`));
    graph.push(
      `[${first + k}:v]scale=1920:1080,format=rgba,fade=in:st=0:d=${f}:alpha=1,` +
        `fade=out:st=${(to - o.from).toFixed(3)}:d=${f}:alpha=1,${layer(`c${k}`, o.from)}`,
    );
    graph.push(`[${prev}][c${k}]overlay=0:0:eof_action=pass[o${k}]`);
    prev = `o${k}`;
  }
  graph.push(
    `[${prev}]fade=out:st=${(total - fadeOut).toFixed(3)}:d=${fadeOut},format=yuv420p[out]`,
  );
  await run(ffmpeg, [
    ...["-y", "-loglevel", "error", ...inputs, "-filter_complex", graph.join(";")],
    ...["-map", "[out]", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-r", "60"],
    ...["-pix_fmt", "yuv420p", "-movflags", "+faststart", "-t", total.toFixed(3), join(out, name)],
  ]);
  console.log(`${name}: ${total.toFixed(2)} s`);
}

if (mode === "capture") {
  const names = args.slice(1).filter((a) => !a.startsWith("--"));
  await capture(names.length ? names : Object.keys(clips));
} else if (mode === "cut") await cut();
else {
  console.log(
    "usage: node tools/film.mjs capture [lake|shallows|beach] [--out=dir] | cut [--out=dir]",
  );
  process.exitCode = 1;
}
