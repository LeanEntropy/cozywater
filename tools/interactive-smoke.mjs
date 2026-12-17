import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

// Local hardware test. Serve only the built package and Three modules through
// Playwright routing. No development server or external network is needed.
const out = resolve(process.argv[2] ?? "examples/dist/interactive-test");
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(out, "chrome-"));
let browser;
try {
  browser = await chromium.launchPersistentContext(profile, {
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
    ],
    ignoreDefaultArgs: ["--enable-automation"],
  });
  const page = browser.pages()[0];
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text());
    }
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name)
      return route.fulfill({
        contentType: "text/html",
        body: `<link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/three.module.js"}}</script>`,
      });
    if (!/^[a-zA-Z0-9_.-]+\.js$/.test(name)) return route.abort();
    return route.fulfill({
      path: resolve(
        name.startsWith("three.") ? "node_modules/three/build" : "packages/water/dist",
        name,
      ),
      contentType: "text/javascript",
    });
  });
  await page.goto("http://127.0.0.1/");
  const gpu = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
  });
  console.log(gpu);
  assert.match(gpu, /NVIDIA.*T1200/i);
  const report = await page.evaluate(async () => {
    const T = await import("three");
    const { Water } = await import("/index.js");
    const renderer = new T.WebGLRenderer({ preserveDrawingBuffer: true });
    renderer.setSize(960, 540);
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(44, 16 / 9, 0.1, 500);
    scene.background = new T.Color(0x8cbfef);
    scene.add(new T.HemisphereLight(0xfff3df, 0x7899bb, 1.6));
    const sun = new T.DirectionalLight(0xffdda0, 2);
    sun.position.set(1, 4, -5);
    scene.add(sun);
    camera.position.set(0, 4, 5);
    camera.lookAt(0, 0, 0);
    const p = { x: 0, z: 0 };
    const water = new Water({
      renderer,
      scene,
      camera,
      bounds: { size: 64 },
      quality: "medium",
      reflection: false,
      wake: false,
    });
    await water.ready;
    const post = { x: 1.2, z: 0, radius: 0.36 };
    const obstacle = water.addObstacle(post);
    const mesh = new T.Mesh(
      new T.CylinderGeometry(0.36, 0.36, 3, 12),
      new T.MeshStandardMaterial({ color: 0x73432a }),
    );
    mesh.position.x = post.x;
    scene.add(mesh);
    const render = () => {
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL("image/png");
    };
    const tick = 1 / 60;
    water.update(tick);
    const baseline = render();
    water.enableInteractive({ follow: () => p });
    const field = water.field;
    const n = field.inputs.grid.resolution;
    const samples = new Uint16Array(n * n * 4);
    let peak = 0,
      solidCells = 0,
      checks = 0;
    async function check() {
      await renderer.readRenderTargetPixelsAsync(field.read, 0, 0, n, n, samples);
      let high = 0,
        solids = 0;
      for (let i = 0; i < samples.length; i += 4) {
        const h = T.DataUtils.fromHalfFloat(samples[i]);
        if (!Number.isFinite(h) || Math.abs(h) > 0.451) throw Error(`unstable height ${h}`);
        if (samples[i + 1] === 0x4000) solids++;
        high = Math.max(high, Math.abs(h));
      }
      peak = Math.max(peak, high);
      solidCells = Math.max(solidCells, solids);
      checks++;
      return high;
    }
    water.splash(p, 0.24, 0.55);
    const frames = [];
    for (let i = 0; i < 6; i++) {
      field.update(renderer, tick * (i ? 6 : 1));
      frames.push(render());
    }
    const signal = await check();
    if (signal < 0.001 || !solidCells || solidCells > 40)
      throw Error(`Invalid patch ${JSON.stringify({ signal, solidCells })}`);
    const body = water.addDisturber({ position: () => p, radius: 0.4 });
    for (let i = 0; i < 36000; i++) {
      p.x = Math.sin(i * 0.012) * 3;
      water.splash(p, 0.12, 0.42);
      field.update(renderer, tick);
      if ((i + 1) % 600 === 0) await check();
    }
    body.remove();
    for (let i = 0; i < 150; i++) field.update(renderer, 8 * tick);
    const settled = await check();
    water.disableInteractive();
    const after = render();
    // Exercise the public host update path and compare identical impulses
    // with and without the solid. Keep the visible post in both draws.
    async function pressure() {
      water.enableInteractive({ follow: () => p });
      water.splash(p, 0.24, 0.55);
      for (let i = 0; i < 25; i++) water.update(tick);
      await renderer.readRenderTargetPixelsAsync(water.field.read, 0, 0, n, n, samples);
      return Array.from({ length: n * n }, (_, i) => T.DataUtils.fromHalfFloat(samples[i * 4]));
    }
    p.x = 0;
    const blocked = await pressure();
    obstacle.remove();
    const clear = await pressure();
    let reflected = 0;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n / 2 + 4; i++) {
        const k = j * n + i;
        reflected = Math.max(reflected, Math.abs(blocked[k] - clear[k]));
      }
    if (!(reflected > 0.001)) throw Error("No reflected signal upstream of post");
    water.dispose();
    renderer.dispose();
    return {
      baseline,
      frames,
      reflected,
      identical: after === baseline,
      signal,
      checks,
      peak,
      solidCells,
      settled,
      n,
    };
  });
  const { baseline, frames, ...metrics } = report;
  for (const [i, data] of [baseline, ...frames].entries())
    writeFileSync(
      join(out, i ? `splash-${i}.png` : "off.png"),
      Buffer.from(data.split(",")[1], "base64"),
    );
  writeFileSync(join(out, "stability.json"), JSON.stringify({ gpu, ...metrics }, null, 2));
  console.log(metrics);
  assert.deepEqual(errors, []);
  assert(metrics.identical);
  assert.equal(new Set([baseline, ...frames]).size, 7);
  assert(metrics.settled < 0.005);
} finally {
  await browser?.close();
  rmSync(profile, { recursive: true, maxRetries: 6, retryDelay: 300 });
}
