import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build, preview } from "vite";
import { measureSeams, saver } from "./seams.mjs";
import { photographSeams } from "./seamViews.mjs";

const ci = process.argv.includes("--ci");
const out = process.argv.find((arg) => arg.startsWith("--out="))?.slice(6);
const root = resolve("packages/water/test/parity");
const input = (name) => resolve(root, name);
const config = {
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: "error",
  build: { rolldownOptions: { input: ["index.html", "visible.html"].map(input) } },
  plugins: out ? [saver(resolve(out))] : [],
  preview: { host: "127.0.0.1", port: 0 },
};
await build(config);
const server = await preview(config);
let browser;
try {
  // CI runs numeric assertions only. Never report CI frame times.
  browser = await chromium.launchPersistentContext(
    "",
    ci
      ? { headless: true }
      : {
          viewport: null,
          channel: "chrome",
          headless: false,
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
  const page = browser.pages()[0] ?? (await browser.newPage());
  const issues = [];
  page.on("pageerror", (e) => issues.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") issues.push(m.text());
  });
  const url = new URL(server.resolvedUrls.local[0]);
  const requireGpu = process.argv.find((arg) => arg.startsWith("--gpu="));
  if (requireGpu) url.searchParams.set("gpu", requireGpu.slice(6));
  await page.goto(url.href);
  const data = await page.evaluate(() => window.parity());
  console.log(data);
  const walls = await page.evaluate(() => window.walls());
  console.log("Walls", walls);
  // The wake map is drawn once more when the last wake ends, then left alone full of zeros.
  const idle = await page.evaluate(() => window.wakeIdle());
  console.log("Idle wake field", idle);
  for (const { name, drawn, peak } of idle) {
    assert.equal(drawn, name !== "idle", "Unexpected wake draw: " + name);
    assert(name === "active" ? peak > 0.01 : peak === 0, "Wrong wake map: " + name);
  }
  if (process.argv.includes("--webgpu")) {
    const native = await page.evaluate(() => window.wallsGPU());
    console.log("WebGPU walls", native);
    walls.push(...native);
    const wakes = await page.evaluate(() => window.wakes());
    console.log("WebGPU wake field", wakes);
    for (const { name, peak, max, mean } of wakes) {
      assert(name === "clear" ? peak === 0 && max === 0 : peak > 0.1);
      assert(max <= 0.002 && mean < 0.00001, "Wake mismatch in " + name);
    }
    const trails = await page.evaluate(() => window.foamTrail());
    console.log("WebGPU foam trail", trails);
    // 8-bit levels, the second renderer against the first.
    for (const { name, peak, max, extra } of trails.results) {
      assert(peak > 50 && max <= 2, "Foam trail mismatch in " + name);
      assert.equal(extra, 0, "Foam doubles where trails cross in " + name);
    }
    assert.deepEqual(trails.sizes, [0, 1024, 2048, 1024, 0]);
    assert.equal(trails.shaders, 2, "Expected a new shader for the first boat and after the last");
    assert.deepEqual(trails.left, [0, 0], "The foam map leaked");
    const carried = await page.evaluate(() => window.foam());
    console.log("WebGPU carried foam", carried);
    assert(carried.peak[0] > 0.5 && carried.peak[1] > 0.1, "Expected carried foam");
    assert(carried.mean.every((e) => e <= 0.002) && carried.far <= 0.002, "Carried foam mismatch");
    const bank = await page.evaluate(() => window.shore());
    // The thin sheet tints the sand: covered, the pixel gains blue that wet or dry sand lacks.
    const covered = bank.frames.map(([, , b]) => b > 2 * bank.dry[2]);
    console.log("WebGPU shore", bank.dry, covered.map(Number).join(""));
    // Separate bores: the sheet arrives at least twice, and between two arrivals the sand is
    // uncovered, darker than dry and drying.
    const starts = covered.flatMap((c, i) => (c && i && !covered[i - 1] ? [i] : []));
    assert(starts.length >= 2, "Expected successive bores");
    const gap = covered.slice(0, starts[1]).lastIndexOf(true) + 1;
    const [first, last] = [bank.frames[gap], bank.frames[starts[1] - 1]];
    assert(first[0] < bank.dry[0], "Expected a wet mark after the backwash");
    assert(first[0] < last[0] && last[0] <= bank.dry[0], "Expected the mark to dry");
    assert.deepEqual(bank.restored, bank.dry);
    const thin = await page.evaluate(() => window.shallows());
    console.log("WebGPU shallows", thin);
    for (const { depth, green, mean } of thin) {
      assert(green > 20, "Expected lit water at " + depth);
      assert(mean <= 1.5, "The shallows differ from WebGL2 at " + depth);
    }
    const results = await page.evaluate(() => window.transmission());
    console.log("WebGPU transmission", results);
    assert.equal(results.length, 6);
    for (const { metres, rate, bed, object, weight } of results) {
      const t = Math.max(0, Math.min(1, (metres - 0.65) / 0.85));
      const expected = 255 * Math.exp(-2 * metres * rate) * (1 - t * t * (3 - 2 * t));
      assert(Math.abs(bed - expected) <= 1);
      assert(Math.abs(bed - object) <= 1);
      if (metres !== 1.5) assert.equal(weight, metres < 1.5 ? 255 : 0);
    }
  }
  for (const webgpu of process.argv.includes("--webgpu") ? [false, true] : [false]) {
    const moved = await page.evaluate((webgpu) => window.level(webgpu), webgpu);
    console.log("Moving level", webgpu ? "WebGPU" : "WebGL2", moved);
    assert(moved.some(({ blend }) => blend > 0.2 && blend < 0.8), "Expected blended levels");
    assert(moved.at(-1).level === 0.33, "Expected the water to arrive");
    // Half floats: 2 mm of depth, 1.6 cm of distance.
    for (const { depth, shore } of moved)
      assert(depth <= 0.005 && shore <= 0.02, "CPU / GPU mismatch in the maps of a moving level");
  }
  const seams = {
    backends: process.argv.includes("--webgpu") ? ["webgl2", "webgpu"] : ["webgl2"],
    out: out && resolve(out),
    gpu: requireGpu?.slice(6),
  };
  if (process.argv.includes("--seams")) await measureSeams(page, seams);
  if (process.argv.includes("--visible")) await photographSeams(page, url, seams);
  assert.deepEqual(issues, []);
  // Water at solid walls, blocks excluded: height within 0.1 mm. CI's software renderer has a less
  // exact sin and cos, off by up to 0.0002 where Vulkan allows 0.0005. That alone moves the water by
  // up to 0.13% of its largest height; with exact ones in the same shader it is within 0.02 mm.
  // The lapping's slope leaves out how strength changes between two objects, the waves' return how
  // its envelope does.
  for (const { name, height, slope, peak } of walls) {
    assert(peak > (name === "calm lapping" ? 0.01 : 0.05), "Expected water at walls to move: " + name);
    assert(height <= (ci ? 0.0015 * peak : 0.0001), "CPU / GLSL mismatch in wall height: " + name);
    if (name !== "return") assert(slope <= 0.09, "CPU / GLSL mismatch in lapping slope");
  }
  assert.equal(data.count, 4096);
  for (const [i, tolerance] of [0.0001, 0.005, 0.0001, 0.001].entries()) {
    assert(
      data.errors[i] <= tolerance,
      "CPU / GLSL mismatch in " + ["depth", "swell", "distance", "phase"][i],
    );
  }
  // Wind waves: 5 cm significant amplitude. Height within 0.1 mm, slope within 0.001.
  assert(data.wind <= 0.0001, "CPU / GLSL mismatch in wind wave height");
  assert(data.windSlope <= 0.001, "CPU / GLSL mismatch in wind wave slope");
  // Surf crests: height within 1 mm, slope within 0.01, whitewater within 0.01, run-up 2 mm.
  for (const [i, tolerance] of [0.001, 0.01, 0.01, 0.002].entries())
    assert(
      data.surf[i] <= tolerance,
      "CPU / GLSL mismatch in surf " + ["height", "slope", "foam", "run-up"][i],
    );
  assert(data.foam <= 0.001, "CPU / GLSL mismatch in run-up foam");
  assert(data.speed <= 0.001, "CPU / GLSL mismatch in run-up speed");
} finally {
  await browser?.close();
  await server.close();
}
