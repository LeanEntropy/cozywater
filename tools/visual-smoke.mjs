import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
import { waterPasses } from "./waterbench.mjs";

const ci = process.argv.includes("--ci");
const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
const server = await preview({
  root: resolve("examples"),
  configFile: false,
  envDir: false,
  preview: { host: "127.0.0.1", port: 0 },
});
let browser, version;
const report = {};
const tier = process.argv.find((v) => v.startsWith("--tier="))?.slice(7) ?? "medium";
assert(["low", "medium", "high"].includes(tier));
try {
  browser = await chromium.launchPersistentContext(
    "",
    ci
      ? { headless: true, viewport: { width: 800, height: 450 } }
      : {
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
        },
  );
  const page = browser.pages()[0];
  const issues = [];
  page.on("pageerror", (e) => {
    issues.push(e.message);
    console.error(e);
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      issues.push(m.text());
      console.error(m.text());
    }
  });
  if (!ci) {
    const session = await browser.newCDPSession(page);
    const { windowId, bounds } = await session.send("Browser.getWindowForTarget");
    if (bounds.windowState !== "normal")
      await session.send("Browser.setWindowBounds", {
        windowId,
        bounds: { windowState: "normal" },
      });
    await session.send("Browser.setWindowBounds", {
      windowId,
      bounds: { width: 1920, height: 1080 },
    });
    version = (await session.send("Browser.getVersion")).product;
    await session.detach();
  }
  for (const name of ["pond-floating-box", "lake-shore-sdf", "river"]) {
    await page.goto(
      `${server.resolvedUrls.local[0] + name}/?probe&tier=${tier}${ci ? "" : "&hardware"}`,
    );
    await page.waitForFunction(() => window.demo?.water.debugState().time > 0.45);
    const state = await page.evaluate(() => ({
      gpu: window.demo.gpu,
      outer: [outerWidth, outerHeight],
      size: [innerWidth, innerHeight],
      ...window.demo.water.debugState(),
    }));
    assert(state.sources.length > 0);
    if (!ci) {
      assert.match(state.gpu, /NVIDIA.*T1200/i);
      assert.deepEqual(state.outer, [1920, 1080]);
      if (out) await page.screenshot({ path: resolve(out, `${name}.png`) });
      if (process.argv.includes("--measure")) {
        await page.waitForTimeout(1500);
        state.tier = tier;
        state.browser = version;
        state.frameRun = await page.evaluate(measure);
        state.passes = await page.evaluate(waterPasses);
      }
    }
    // Exercise both shader variants and the asynchronous SDF replacement.
    for (const [tier, size] of [
      ["High", 256],
      ["Low", 128],
      ["Medium", 128],
    ]) {
      await page.locator("select").selectOption({ label: tier });
      await page.waitForFunction(
        ([tier, size]) => {
          const d = window.demo.water.debugState();
          return (
            !document.querySelector("select").disabled &&
            d.shoreWidth === size &&
            d.quality.mirror === tier
          );
        },
        [{ High: 1280, Low: 384, Medium: 640 }[tier], size],
      );
      await page.evaluate(
        () =>
          new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      );
      const depth = await page.evaluate(
        () => window.demo.water.mesh.material.uniforms.shoreClip.value.x,
      );
      assert.equal(depth > 0, tier === "High", `${name} ${tier} contact foam`);
    }
    await page.getByText("Pause", { exact: true }).click();
    const stats = await page.evaluate(pixels);
    console.log(name, state.gpu, state.frameRun, state.passes, stats);
    assert.deepEqual(issues, []);
    assert(stats.error === 0 && stats.deviation > 5 && stats.water > 1000 && stats.foam > 0);
    if (name !== "pond-floating-box")
      assert(stats.sheet > 0 && stats.shallow > 0 && stats.deep > 0, JSON.stringify(stats));
    report[name] = { ...state, stats };
  }
  if (!ci && out)
    writeFileSync(resolve(out, `smoke-${tier}.json`), JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  await server.close();
}

// Sample the display immediately after presentation. The diagnostic pass uses
// the same frozen pose and records actual foam contributions and ramp regions.
async function pixels() {
  const { probe, water, renderer } = window.demo;
  const gl = renderer.getContext();
  const w = gl.drawingBufferWidth,
    h = gl.drawingBufferHeight;
  const rgba = new Uint8Array(w * h * 4);
  function read() {
    return new Promise((done) => {
      probe.after = () => {
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        delete probe.after;
        done();
      };
    });
  }
  await read();
  let sum = 0,
    squares = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const l = (rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3;
    sum += l;
    squares += l * l;
  }
  const deviation = Math.sqrt(squares / (w * h) - (sum / (w * h)) ** 2);
  water.extend("foam", "vec3 beforeFoam=water;");
  water.extend(
    "afterColor",
    `
 float band=sd<.85?0.:(max(depth,sd*.41)<shoreCycle.z?0.25:1.);
 col=vec3(step(.003,length(water-beforeFoam)),band,1.);
 `,
  );
  await read();
  let sheet = 0,
    shallow = 0,
    deep = 0,
    foam = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 2] !== 255 || (rgba[i] !== 0 && rgba[i] !== 255)) continue;
    if (rgba[i + 1] === 0) sheet++;
    else if (Math.abs(rgba[i + 1] - 137) < 3) shallow++;
    else if (rgba[i + 1] === 255) deep++;
    else continue;
    if (rgba[i] === 255) foam++;
  }
  const count = sheet + shallow + deep;
  return {
    deviation,
    water: count,
    sheet,
    shallow,
    deep,
    foam,
    foamPercent: (100 * foam) / count,
    error: gl.getError(),
  };
}

function measure() {
  const { probe, renderer } = window.demo;
  const gl = renderer.getContext();
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const queue = [],
    gpu = [],
    frames = [];
  let first,
    last,
    finished = false,
    invalid = false,
    calls = 0,
    triangles = 0;
  return new Promise((resolve, reject) => {
    function summary(values) {
      values.sort((a, b) => a - b);
      const p = (k) => +values[Math.ceil(k * values.length) - 1].toFixed(3);
      return { samples: values.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) };
    }
    probe.before = (now) => {
      if (!document.hasFocus() || document.hidden) invalid = true;
      if (timer) {
        if (gl.getParameter(timer.GPU_DISJOINT_EXT)) invalid = true;
        while (queue.length && gl.getQueryParameter(queue[0], gl.QUERY_RESULT_AVAILABLE)) {
          const q = queue.shift();
          gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(q);
        }
      }
      if (finished) {
        if (queue.length) return;
        delete probe.before;
        if (invalid || frames.length < 2) return reject(Error("Invalid GPU run"));
        resolve({
          elapsed: last - first,
          fps: (frames.length * 1000) / (last - first),
          frame: summary(frames),
          gpu: timer ? summary(gpu) : null,
          calls,
          triangles,
        });
        return;
      }
      if (last !== undefined) frames.push(now - last);
      first ??= now;
      last = now;
      if (timer) {
        const q = gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
        queue.push(q);
      }
    };
    probe.after = () => {
      if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT);
      calls = Math.max(calls, renderer.info.render.calls);
      triangles = Math.max(triangles, renderer.info.render.triangles);
      if (last - first >= 10000) {
        finished = true;
        delete probe.after;
      }
    };
  });
}
