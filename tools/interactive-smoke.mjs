import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { checkGpu, expectedGpu } from "../examples/hardware.ts";

// Local hardware test. Serve only the built package and Three modules through
// Playwright routing. No development server or external network is needed.
const expected = expectedGpu(process.argv);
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
  page.on("pageerror", (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  await page.route("**/*", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name)
      return route.fulfill({
        contentType: "text/html",
        body: `<link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/three.module.js","three/webgpu":"/three.webgpu.js","three/tsl":"/three.tsl.js"}}</script>`,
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
  checkGpu(gpu, expected);
  const report = await page.evaluate(async ([compute, readback, gpu]) => {
    const T = await import("three");
    const { Water, Floater } = await import(compute ? "/webgpu.js" : "/index.js");
    const renderer = compute
      ? new (await import("three/webgpu")).WebGPURenderer()
      : new T.WebGLRenderer({ preserveDrawingBuffer: true });
    let adapter;
    if (compute) {
      await renderer.init();
      const device = renderer.backend.device;
      adapter = device?.adapterInfo.vendor;
      if (!adapter || !gpu.toLowerCase().includes(adapter.toLowerCase()))
        throw Error("Unexpected WebGPU adapter " + adapter);
      device.addEventListener("uncapturederror", (e) => console.error(e.error.message));
    }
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
    async function read(field) {
      if (!compute) return renderer.readRenderTargetPixelsAsync(field.read, 0, 0, n, n, samples);
      const backend = renderer.backend,
        device = backend.device;
      const buffer = device.createBuffer({
        size: samples.byteLength,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer(
        { texture: backend.get(field.read).texture },
        { buffer, bytesPerRow: n * 8 },
        [n, n],
      );
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      samples.set(new Uint16Array(buffer.getMappedRange()));
      buffer.unmap();
      buffer.destroy();
    }
    async function check() {
      await read(field);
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
    async function pressure(scroll = false) {
      water.enableInteractive({ follow: () => p });
      water.splash(p, 0.24, 0.55);
      for (let i = 0; i < 25; i++) {
        if (scroll && i === 12) {
          p.x = (7 * 30) / n;
          p.z = (-4 * 30) / n;
        }
        water.update(tick);
      }
      await read(water.field);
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
    const shifted = await pressure(true);
    let scrollError = 0;
    for (let j = 48; j < n - 48; j++)
      for (let i = 48; i < n - 48; i++) {
        scrollError = Math.max(
          scrollError,
          Math.abs(shifted[j * n + i] - clear[(j - 4) * n + i + 7]),
        );
      }
    if (scrollError > 0.0001) throw Error("Scroll drift " + scrollError);

    // Compare a live CPU probe with the four central half-float texels.
    water.enableInteractive({ follow: () => p, buoyancy: true });
    water.splash(p, 0.24, 0.55);
    water.update(tick);
    const floater = new Floater(water, { radius: 0.04, tilt: 1, ease: 1 });
    const analytic = water.heightAt(p.x, p.z);
    floater.update(p, 0);
    const before = floater.y;
    await read(water.field);
    let expected = 0;
    for (const i of [n / 2 - 1, n / 2])
      for (const j of [n / 2 - 1, n / 2])
        expected += T.DataUtils.fromHalfFloat(samples[(j * n + i) * 4]) / 4;
    for (let i = 0; i < 60 && water.heightAt(p.x, p.z) === analytic; i++)
      await new Promise(requestAnimationFrame);
    const lift = water.heightAt(p.x, p.z) - analytic;
    floater.update(p, 0);
    const bob = floater.y - before;
    if (!(expected > 0.1 && Math.abs(lift - expected) < 0.0001 && bob > 0.1))
      throw Error(JSON.stringify({ expected, lift, bob }));
    water.update(tick);
    water.disableInteractive();
    const disabled = water.heightAt(p.x, p.z);
    await new Promise(requestAnimationFrame);
    if (water.heightAt(p.x, p.z) !== disabled || water.queries.ripples)
      throw Error("Late read survived disable");
    water.enableInteractive({ follow: () => p, buoyancy: readback });

    // Windowed frame pacing and isolated solver cost. The surface draw
    // contributes to frame time but is outside the solver query.
    const gl = compute ? null : renderer.getContext();
    const timer = gl?.getExtension("EXT_disjoint_timer_query_webgl2");
    if (compute)
      renderer.backend.trackTimestamp = renderer.backend.device.features.has("timestamp-query");
    const framesMs = [],
      solver = [],
      pending = [];
    const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
    renderer.info.autoReset = false;
    water.addDisturber({ position: () => p, radius: 0.4 });
    for (let i = 0; i < 30; i++) {
      water.update(tick);
      renderer.render(scene, camera);
      await raf();
    }
    if (compute && renderer.backend.trackTimestamp)
      await Promise.all(["compute", "render"].map((k) => renderer.resolveTimestampsAsync(k)));
    const start = await raf();
    let last = start;
    while (last - start < 10000) {
      renderer.info.reset();
      p.x = Math.sin(framesMs.length * 0.024);
      if (framesMs.length % 24 === 0) water.splash(p, 0.12, 0.42);
      if (timer) {
        const q = gl.createQuery();
        pending.push(q);
        gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      }
      water.field.update(renderer, tick);
      if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT);
      renderer.render(scene, camera);
      if (compute && renderer.backend.trackTimestamp) {
        const [ms] = await Promise.all(
          ["compute", "render"].map((k) => renderer.resolveTimestampsAsync(k)),
        );
        if (Number.isFinite(ms)) solver.push(ms);
      }
      const now = await raf();
      framesMs.push(now - last);
      last = now;
      if (timer) {
        if (gl.getParameter(timer.GPU_DISJOINT_EXT)) throw Error("Disjoint GPU timer");
        while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
          const q = pending.shift();
          solver.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(q);
        }
      }
    }
    for (const q of pending) gl.deleteQuery(q);
    function stats(a) {
      a.sort((x, y) => x - y);
      const at = (p) => a[Math.ceil(a.length * p) - 1];
      return { samples: a.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
    }
    const timing = {
      readback,
      frames: stats(framesMs),
      solver: stats(solver),
      draws: renderer.info.render.drawCalls ?? renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
    water.dispose();
    renderer.dispose();
    return {
      adapter,
      baseline,
      frames,
      buoyancy: { expected, lift, bob },
      reflected,
      scrollError,
      timing,
      identical: after === baseline,
      signal,
      checks,
      peak,
      solidCells,
      settled,
      n,
    };
  }, [process.argv.includes("--webgpu"), !process.argv.includes("--analytic-buoyancy"), gpu]);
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
