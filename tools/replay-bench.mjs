// Times two builds of the examples against each other. Both draw the same frames.
// node tools/replay-bench.mjs --old=<examples/dist> --new=<examples/dist> "--gpu=RTX 3070"
//   [--scenes=bench/idle,boat] [--renderers=webgl2,webgpu] [--tier=high] [--pairs=6] [--out=<json>]
//   [--old-query=foam=1 --new-query=foam=4]  settings of the scene that differ between the sides
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
import { checkGpu, checkVendor, expectedGpu } from "../examples/hardware.ts";
import { tiers } from "../packages/water/dist/index.js";
import { glRows, gpuRows, judge, summarize } from "./replay.mjs";

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const expected = expectedGpu(process.argv);
const tier = option("tier", "high");
const pairs = Number(option("pairs", "6"));
const run = { warmup: Number(option("warmup", "120")), frames: Number(option("frames", "600")) };
const scenes = option(
  "scenes",
  "bench/idle,pond-floating-box,lake-shore-sdf,river,boat,island,demos/tarn/beach",
).split(",");
const renderers = option("renderers", "webgl2,webgpu").split(",");

// The hash of its files tells which build a page came from.
function hash(dir) {
  const sum = createHash("sha256");
  for (const name of readdirSync(dir, { recursive: true }).sort())
    if (statSync(join(dir, name)).isFile()) sum.update(name).update(readFileSync(join(dir, name)));
  return sum.digest("hex").slice(0, 12);
}

const builds = [];
let browser;
try {
  for (const side of ["old", "new"]) {
    const outDir = resolve(option(side) ?? assert.fail(`Missing --${side}=<examples/dist>`));
    const server = await preview({
      configFile: false,
      envDir: false,
      logLevel: "error",
      build: { outDir },
      preview: { host: "127.0.0.1", port: 0 },
    });
    builds.push({ side, dir: outDir, hash: hash(outDir), server });
  }
  browser = await chromium.launchPersistentContext("", {
    channel: "chrome",
    headless: false,
    viewport: null,
    args: [
      "--force_high_performance_gpu",
      "--force-device-scale-factor=1",
      "--window-size=1920,1080",
      "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      // Without the display limit the GPU keeps a high clock, and times vary less.
      "--disable-gpu-vsync",
      "--disable-frame-rate-limit",
      // WebGPU rounds timestamps to 0.1 ms otherwise.
      "--disable-dawn-features=timestamp_quantization",
    ],
    ignoreDefaultArgs: ["--enable-automation"],
  });
  await compare(browser.pages()[0]);
} finally {
  await browser?.close();
  for (const { server } of builds) await server.close();
}

async function compare(page) {
  const issues = [];
  page.on("pageerror", (e) => issues.push(e.message));
  page.on("console", (m) => m.type() === "error" && issues.push(m.text()));
  const report = [];
  let size;

  async function time(build, scene, renderer) {
    const tarn = scene.startsWith("demos/tarn");
    const url = new URL(`${scene}/`, build.server.resolvedUrls.local[0]);
    const params = Object.fromEntries(new URLSearchParams(option(`${build.side}-query`, "")));
    Object.assign(params, { probe: "", replay: "", renderer, [tarn ? "quality" : "tier"]: tier });
    if (!tarn) Object.assign(params, { hardware: "", ...(expected && { gpu: expected }) });
    url.search = new URLSearchParams(params);
    await page.goto(url.href);
    await page.waitForFunction(() => window.demo);
    const state = await page.evaluate(() => {
      const { gpu, renderer, water } = window.demo;
      const { backend, domElement: canvas } = renderer;
      return {
        gpu,
        vendor: backend?.isWebGPUBackend ? backend.device.adapterInfo.vendor : undefined,
        mirror: water?.debugState().quality.mirror,
        css: [innerWidth, innerHeight],
        size: [canvas.width, canvas.height],
      };
    });
    if (state.gpu) checkGpu(state.gpu, expected);
    if (renderer === "webgpu") checkVendor(state.vendor, state.gpu ?? "NVIDIA");
    else assert.equal(state.vendor, undefined, "Expected WebGL2");
    if (!tarn) assert.equal(state.mirror, tiers[tier].mirror, "Wrong tier");
    for (const [i, css] of state.css.entries())
      assert(Math.abs(state.size[i] - css * tiers[tier].scale) <= 1, `Drawing size ${state.size}`);
    size ??= state.size;
    assert.deepEqual(state.size, size, "The drawing size changed");
    const rows = await page.evaluate(renderer === "webgpu" ? gpuRows : glRows, run);
    assert.equal(rows.length, run.frames);
    assert.deepEqual(issues, []);
    return summarize(rows);
  }

  for (const scene of scenes)
    for (const renderer of renderers) {
      // The Tarn pages do not expose the passes of their WebGL2 water.
      if (renderer === "webgl2" && scene.startsWith("demos/tarn")) continue;
      const runs = [];
      for (let pair = 0; pair < pairs; pair++) {
        const [old, next] = builds;
        const both = {};
        for (const build of pair % 2 ? [next, old] : [old, next])
          both[build.side] = await time(build, scene, renderer);
        runs.push(both);
      }
      const passes = {};
      console.log(scene, renderer, tier);
      for (const kind of Object.keys(runs[0].old)) {
        const verdict = judge(runs.map((r) => [r.old[kind], r.new[kind]]));
        const draws = builds.map(({ side }) => runs[0][side][kind].draws?.join("-") ?? "");
        passes[kind] = { ...verdict, draws };
        const ms = (value) => value.toFixed(3);
        console.log(
          `  ${kind.padEnd(8)}${ms(verdict.old)} -> ${ms(verdict.new)} ms, saves ${ms(verdict.saving)} (p95 ${ms(verdict.savingP95)}), pairs ${verdict.mean.map(ms).join(" ")}, draws ${draws.join(" -> ")}${verdict.saved ? " SAVED" : verdict.slower ? " SLOWER" : ""}`,
        );
      }
      report.push({ scene, renderer, tier, passes, runs });
    }
  const setup = {
    gpu: expected,
    browser: await page.evaluate(() => navigator.userAgent),
    size,
    ...run,
    builds: builds.map(({ side, dir, hash }) => ({ side, dir, hash })),
  };
  console.log(setup);
  const out = option("out");
  if (out) writeFileSync(out, JSON.stringify({ setup, report }, null, 1));
}
