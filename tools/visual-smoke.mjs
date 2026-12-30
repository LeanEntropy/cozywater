import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
import { checkGpu, checkVendor, expectedGpu } from "../examples/hardware.ts";
import { checkTide, compareDemos, demos } from "./compare-demos.mjs";
import { coldProbe, gpuPasses, gpuStartup, measure, waterPasses } from "./waterbench.mjs";

const webgpu = process.argv.includes("--webgpu");
const measuring = process.argv.includes("--measure");
const ci = process.argv.includes("--ci");
assert(!(ci && measuring), "Benchmarks require windowed Chrome");
const expected = expectedGpu(process.argv);
assert(!(ci && expected), "CI does not check the adapter. Use --gpu in windowed Chrome");
const hardware = `&hardware${expected ? `&gpu=${encodeURIComponent(expected)}` : ""}`;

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
  if (process.argv.includes("--compare")) {
    assert(
      !ci && !measuring && !webgpu && out,
      "Use --compare --out=<directory> in windowed Chrome",
    );
    await compareDemos(
      page,
      server.resolvedUrls.local[0],
      tier,
      out,
      process.argv.includes("--rain"),
      expected,
    );
    assert.deepEqual(issues, []);
  } else await smoke(page, issues);
} finally {
  await browser?.close();
  await server.close();
}

async function smoke(page, issues) {
  if (measuring) await page.addInitScript(webgpu ? gpuStartup : coldProbe);
  for (const name of demos) {
    await page.goto(
      `${server.resolvedUrls.local[0] + name}/?probe&tier=${tier}${webgpu ? "&renderer=webgpu" : ""}${ci ? "" : hardware}`,
    );
    await page.waitForFunction(() => window.demo?.water.debugState().time > 0.45);
    const state = await page.evaluate(() => ({
      gpu: window.demo.gpu,
      outer: [outerWidth, outerHeight],
      size: [innerWidth, innerHeight],
      ...window.demo.water.debugState(),
    }));
    assert.equal(state.sources.length > 0, name !== "tide", `${name} wake sources`);
    if (name === "tide") await checkTide(page);
    if (!ci) {
      console.log(name, state.gpu);
      checkGpu(state.gpu, expected);
      assert.deepEqual(state.outer, [1920, 1080]);
      if (out)
        await page.screenshot({
          path: resolve(out, `${name}-${tier}${webgpu ? "-webgpu" : ""}.png`),
        });
      if (measuring) {
        if (webgpu) {
          checkVendor(
            await page.evaluate(() => window.demo.renderer.backend.device.adapterInfo.vendor),
            state.gpu,
          );
          await page.waitForFunction(() => window.cold);
        }
        state.cold = await page.evaluate(() => window.cold);
        assert((webgpu ? state.cold.pipelines : state.cold.programs) && state.cold.firstFrame > 0);
        await page.waitForTimeout(1500);
        state.tier = tier;
        state.browser = version;
        state.frameRun = await page.evaluate(measure);
        state.passes = await page.evaluate(webgpu ? gpuPasses : waterPasses);
        if (webgpu) {
          console.log(name, state.cold, state.frameRun, state.passes);
          assert.deepEqual(issues, []);
          report[name] = state;
          continue;
        }
      }
    }
    if (webgpu) {
      const device = await page.evaluate(async () => {
        const backend = window.demo.renderer.backend;
        if (!backend?.isWebGPUBackend) return null;
        await backend.device.queue.onSubmittedWorkDone();
        return {
          vendor: backend.device.adapterInfo.vendor,
          draws: window.demo.renderer.info.render.drawCalls,
        };
      });
      if (!device) {
        assert(ci, "Expected native WebGPU");
        assert(await page.getByText("WebGPU unavailable. Using WebGL2.").isVisible());
        assert.equal(
          await page.evaluate(async () => !!(await navigator.gpu?.requestAdapter())),
          false,
          "Fallback despite a WebGPU adapter",
        );
        console.log(name, "WebGPU skipped, runner has no adapter. WebGL2 fallback visible.");
      } else {
        if (!ci) checkVendor(device.vendor, state.gpu);
        assert(device.draws > 0);
        console.log(name, "WebGPU", device);
        for (const [label, width, fieldSize] of [
          ["High", 1280, 384],
          ["Low", 384, 128],
          ["Medium", 640, 256],
        ]) {
          await page.locator("select").selectOption({ label });
          await page.waitForFunction(() => !document.querySelector("select").disabled);
          const result = await page.evaluate(async () => {
            const { renderer, water } = window.demo;
            // Inspect the actual half-float pass after the tier change.
            let mirror, field;
            const previous = renderer.setRenderTarget;
            renderer.setRenderTarget = function (target, ...args) {
              if (target?.texture.name === "water-reflection") mirror = target;
              if (target?.texture.name === "wake-field") field = target;
              return previous.call(this, target, ...args);
            };
            try {
              await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            } finally {
              renderer.setRenderTarget = previous;
            }
            if (!mirror || !field || !water.mesh.visible) throw Error("Missing water pass");
            const pixels = await renderer.readRenderTargetPixelsAsync(
              field,
              0,
              0,
              field.width,
              field.height,
            );
            const half = new Uint16Array(
              pixels.buffer,
              pixels.byteOffset,
              field.width * field.height * 4,
            );
            let active = 0;
            for (let i = 2; i < half.length; i += 4) {
              if (half[i] >= 0x7c00) throw Error("Invalid wake intensity");
              if (half[i] > 0x2400) active++;
            }
            const { width, height } = mirror;
            const data = await renderer.readRenderTargetPixelsAsync(mirror, 0, 0, width, height);
            const colors = new Set();
            for (let i = 0; i < data.length; i += 4) colors.add(data[i]);
            return { width, colors: colors.size, fieldSize: field.width, active };
          });
          assert.equal(result.width, width);
          assert.equal(result.fieldSize, fieldSize);
          assert.equal(result.active > 0, name !== "tide", `${name} wake map`);
          assert(result.colors > 4, `${name} empty mirror`);
          console.log(name, label, result);
        }
      }
      assert.deepEqual(issues, []);
      continue;
    }
    // Exercise both shader variants and the SDF replacement. Tide sets its own SDF resolution.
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
        [{ High: 1280, Low: 384, Medium: 640 }[tier], name === "tide" ? 256 : size],
      );
      await page.evaluate(
        () =>
          new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      );
      const contact = await page.evaluate(
        () => window.demo.water.mesh.material.uniforms.useDepthFoam.value,
      );
      assert.equal(contact, tier === "High", `${name} ${tier} contact foam`);
    }
    // The boat sets out from rest. Look at it once it is fast and has a trail: 5 s in.
    const boats = name === "boat" || name === "race";
    if (boats)
      await page.waitForFunction(() => {
        const { water } = window.demo;
        return water.debugState().time > 5 && water.sources.field.foam.rows > 25;
      });
    await page.getByText("Pause", { exact: true }).click();
    const stats = await page.evaluate(pixels);
    console.log(name, state.gpu, state.cold, state.frameRun, state.passes, stats);
    assert.deepEqual(issues, []);
    assert(stats.error === 0 && stats.deviation > 5 && stats.water > 1000);
    // The boats have no shore, but foam trails. The thin sheet on the Tide beach is see-through.
    if (boats) assert(stats.foam > 0, JSON.stringify(stats));
    else if (name !== "pond-floating-box")
      assert(
        stats.foam && (stats.sheet || name === "tide") && stats.shallow && stats.deep,
        JSON.stringify(stats),
      );
    if (name === "lake-shore-sdf") {
      const samples = await page.evaluate(matchedDepths);
      console.log("Matched bed and opaque geometry", samples);
      for (const [bed, object] of samples) {
        assert(bed >= 0 && object >= 0 && Math.abs(bed - object) <= 1);
      }
      assert(samples[0][0] > samples[1][0] && samples[1][0] > samples[2][0]);
      assert.equal(samples[2][0], 0);
      assert(samples[1][0] > samples[4][0] && samples[4][0] > 0);
      assert.equal(samples[5][0], 0);
      assert(samples[3][0] < samples[1][0]);
    }
    report[name] = { ...state, stats };
  }
  if (webgpu && !ci && !measuring) {
    // Exercise the unavailable-adapter notice on a native WebGPU machine.
    // Keep the real hardware WebGL context for the fallback.
    await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
    for (const name of demos) {
      await page.goto(`${server.resolvedUrls.local[0] + name}/?probe${hardware}&renderer=webgpu`);
      await page.waitForFunction(() => window.demo?.water.debugState().time > 0.1);
      const state = await page.evaluate(() => ({
        gpu: window.demo.gpu,
        gl: window.demo.renderer.isWebGLRenderer,
      }));
      checkGpu(state.gpu, expected);
      assert(state.gl);
      assert(await page.getByText("WebGPU unavailable. Using WebGL2.").isVisible());
      assert.deepEqual(issues, []);
      console.log(name, "WebGL2 fallback notice verified");
    }
  }
  if (!ci && out && (!webgpu || measuring))
    writeFileSync(
      resolve(out, `smoke-${tier}${webgpu ? "-webgpu" : ""}.json`),
      JSON.stringify(report, null, 2),
    );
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

// Keep the actual depth resolve and source selection. Set both depths and
// incidence equal to isolate transmission, reading back before tone mapping.
async function matchedDepths() {
  const { water, renderer, probe } = window.demo;
  const mat = water.mesh.material;
  const gl = renderer.getContext();
  const w = gl.drawingBufferWidth,
    h = gl.drawingBufferHeight;
  const pixels = new Uint8Array(w * h * 4);
  const sample = { value: [0, 0] };
  mat.uniforms.testDepthRate = sample;
  mat.fragmentShader = mat.fragmentShader
    .replace("uniform float uBedOn;", "uniform float uBedOn; uniform vec2 testDepthRate;")
    .replace("float hit = depth;", "float hit = testDepthRate.x;")
    .replace(
      "hit = mix(depth,max(0.,gap),sceneWeight);",
      "gap=testDepthRate.x; hit=mix(hit,max(0.,gap),sceneWeight);",
    )
    .replace("hit,cosT,uAbsorb*uBedA.z", "hit,.85,testDepthRate.y")
    .replace(
      "vec3 bedUnder =",
      `
       body=vec3(0.);
       bedLit=vec3(1.,0.,0.);
       sceneLit=vec3(0.,1.,0.);
       vec3 bedUnder =`,
    )
    .replace(
      "// Clear littoral",
      `
       gl_FragColor=vec4(mix(bedUnder.r,bedUnder.g,sceneWeight),sceneWeight,.314,1.);
       return; // Clear littoral`,
    )
    .replace("gl_FragColor=vec4(col,1.);", "discard;");
  mat.needsUpdate = true;
  const rows = [];
  for (const pair of [
    [0.1, 0.35],
    [0.9, 0.35],
    [1.5, 0.35],
    [0.9, 2],
    [1.25, 0.35],
    [2, 0.35],
  ]) {
    sample.value = pair;
    await new Promise((done) => {
      probe.after = () => {
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        delete probe.after;
        done();
      };
    });
    const counts = [0, 0];
    const row = [0, 0];
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.abs(pixels[i + 2] - 152) > 1) continue;
      const source = pixels[i + 1] / 255;
      if (source !== 0 && source !== 1) continue;
      counts[source]++;
      row[source] += pixels[i];
    }
    rows.push(row.map((sum, i) => (counts[i] > 100 ? Math.round(sum / counts[i]) : -1)));
  }
  return rows;
}
