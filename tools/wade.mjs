import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
import { checkGpu, checkVendor, expectedGpu } from "../examples/hardware.ts";
import { gpuPasses, measure, waterPasses } from "./waterbench.mjs";

const expected = expectedGpu(process.argv);
const out = resolve(process.argv[2] ?? "examples/dist/wade-test");
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(out, "chrome-"));
let browser, server;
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
  server = await preview({
    configFile: false,
    envDir: false,
    root: resolve(process.argv.find((arg) => arg.startsWith("--root="))?.slice(7) ?? "examples"),
    preview: { host: "127.0.0.1", port: 4801, strictPort: true },
  });
  console.log("preview PID", process.pid);
  const url = `http://127.0.0.1:4801/demos/wade/?hardware&probe${expected ? `&gpu=${encodeURIComponent(expected)}` : ""}`;
  async function open(renderer, options = "") {
    await page.goto(`${url}&renderer=${renderer}${options}`);
    await page.waitForFunction(() => window.demo, null, { timeout: 20000 });
    const info = await page.evaluate(() => [demo.gpu, !!demo.renderer.backend?.isWebGPUBackend]);
    console.log(info);
    checkGpu(info[0], expected);
    assert.equal(info[1], renderer === "webgpu");
    return info[0];
  }
  async function shot(name) {
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    );
    await page.screenshot({ path: join(out, `${name}.png`) });
  }
  const report = {};
  const whole = process.argv.includes("--whole");
  for (const renderer of whole ? ["webgl2"] : ["webgl2", "webgpu"]) {
    if (process.argv.includes("--rings")) {
      // Identical impact and clock for both lighting states and the permeable obstacle controls.
      for (const hour of [11, 17.5]) {
        for (const [mode, x] of [
          ["splash", -1.7],
          ["post", -0.38],
          ["openPost", -0.38],
          ["rock", 2.15],
          ["openRock", 2.15],
        ]) {
          await open(
            renderer,
            `&fixed&clean&tier=medium&hour=${hour}${mode.startsWith("open") ? "&" + mode : ""}`,
          );
          const click = await page.evaluate((x) => {
            const v = demo.camera.position.clone().set(x, 0, 2.25).project(demo.camera);
            return [((1 + v.x) * innerWidth) / 2, ((1 - v.y) * innerHeight) / 2];
          }, x);
          await page.mouse.click(...click);
          let tick = 0;
          for (const target of [1, 4, 6, 9, 13, 20]) {
            await page.evaluate((n) => {
              for (let i = 0; i < n; i++) demo.probe.step();
            }, target - tick);
            tick = target;
            await shot(`${renderer}-${hour}-${mode}-${tick}`);
          }
        }
      }
      continue;
    }
    if (whole || process.argv.includes("--bench")) {
      for (const tier of whole ? ["medium"] : ["medium", "low", "high"])
        for (const patch of ["off", "on"]) {
          const key = [renderer, tier, patch].join("-");
          const gpu = await open(renderer, `&tier=${tier}&patch=${patch}`);
          await page.waitForTimeout(1800);
          const state = await page.evaluate(() => {
            const { renderer } = demo;
            const frames = [];
            let last,
              calls = 0,
              triangles = 0;
            window.finishFrames = () => {
              delete window.recording;
              frames.sort((a, b) => a - b);
              return {
                calls,
                triangles,
                ms: [0.5, 0.95, 0.99, 1].map((p) => frames[Math.ceil(frames.length * p) - 1]),
              };
            };
            // Observe the same RAF timestamps without replacing the pass hooks.
            window.recording = true;
            requestAnimationFrame(function record(t) {
              if (!window.recording) return;
              if (last) frames.push(t - last);
              last = t;
              const r = renderer.info.render;
              calls = Math.max(calls, r.drawCalls ?? r.calls);
              triangles = Math.max(triangles, r.triangles);
              requestAnimationFrame(record);
            });
            return {
              outer: [outerWidth, outerHeight],
              vendor: renderer.backend?.device.adapterInfo.vendor,
              size: [renderer.domElement.width, renderer.domElement.height],
              active: document.querySelector("[aria-pressed]").getAttribute("aria-pressed"),
            };
          });
          assert.equal(state.active, String(patch === "on"));
          assert.deepEqual(state.outer, [1920, 1080]);
          if (renderer === "webgpu") checkVendor(state.vendor, gpu);
          const passes = await page.evaluate(
            whole ? measure : renderer === "webgpu" ? gpuPasses : waterPasses,
          );
          assert(passes);
          const frames = await page.evaluate(() => window.finishFrames());
          report[key] = { state, passes, frames };
          console.log(key, passes.total ?? passes.gpu, passes.solver ?? "", frames);
          writeFileSync(join(out, "bench.json"), JSON.stringify(report, null, 2));
          await shot(key);
        }
      continue;
    }
    await open(renderer);
    await shot(renderer);
    if (process.argv.includes("--quick")) continue;
    const stats = await page.evaluate(async () => {
      const frames = [];
      let last = 0;
      const { renderer, probe, gpu } = demo;
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS" }));
      setTimeout(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyS" })), 1350);
      return new Promise((resolve) => {
        probe.before = (now) => {
          if (last) frames.push(now - last);
          last = now;
          if (frames.reduce((a, b) => a + b, 0) < 10000) return;
          probe.before = undefined;
          frames.sort((a, b) => a - b);
          const { calls, drawCalls, triangles } = renderer.info.render;
          resolve({
            gpu,
            count: frames.length,
            ms: [0.5, 0.95, 0.99, 1].map((p) => frames[Math.ceil(frames.length * p) - 1]),
            calls: drawCalls ?? calls,
            triangles,
          });
        };
      });
    });
    console.log(stats);
    report[renderer] = stats;
    writeFileSync(join(out, "frames.json"), JSON.stringify(report, null, 2));
    await page.getByText("Ripples on").click();
    await page.getByText("Ripples off").click();
    await page.getByText("Golden hour").click();
    await page.waitForFunction(() => window.demo && location.search.includes("17.5"));
    await shot(`${renderer}-sunset`);
    for (const mode of ["wade", "off", "splash", "post", "openPost"]) {
      await open(
        renderer,
        `&fixed&clean${mode.startsWith("open") ? "&" + mode : mode === "off" ? "&patch=off" : ""}`,
      );
      if (mode === "wade" || mode === "off") await page.keyboard.down("s");
      else {
        const click = await page.evaluate(
          (x) => {
            const v = demo.camera.position.clone().set(x, 0, 2.25).project(demo.camera);
            return [((1 + v.x) * innerWidth) / 2, ((1 - v.y) * innerHeight) / 2];
          },
          mode === "splash" ? -1.7 : -0.38,
        );
        await page.mouse.click(...click);
      }
      for (let i = 0; i < 6; i++) {
        await page.evaluate(
          (n) => {
            for (let j = 0; j < n; j++) demo.probe.step();
          },
          mode === "wade" || mode === "off" ? 5 : i ? 3 : 1,
        );
        await shot(`${renderer}-${mode}${i}`);
      }
      await page.keyboard.up("s");
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await server?.close();
  await browser?.close();
  rmSync(profile, { recursive: true, maxRetries: 6, retryDelay: 300 });
}
