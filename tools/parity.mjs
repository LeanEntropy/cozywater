import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build, preview } from "vite";

const ci = process.argv.includes("--ci");
const config = {
  root: resolve("packages/water/test/parity"),
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: "error",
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
  if (process.argv.includes("--webgpu")) {
    const wakes = await page.evaluate(() => window.wakes());
    console.log("WebGPU wake field", wakes);
    for (const { name, peak, max, mean } of wakes) {
      assert(name === "clear" ? peak === 0 && max === 0 : peak > 0.1);
      assert(max <= 0.002 && mean < 0.00001, "Wake mismatch in " + name);
    }
    const bank = await page.evaluate(() => window.shore());
    console.log("WebGPU shore", bank);
    const [crest, wet, , drying, , next] = bank.frames;
    assert(crest[2] > crest[0] && next[2] > next[0], "Missing blue water sheet");
    assert(wet[0] < drying[0] && drying[0] < bank.dry[0], "Expected dark, then drying sand");
    assert.deepEqual(bank.restored, bank.dry);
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
  assert.deepEqual(issues, []);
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
} finally {
  await browser?.close();
  await server.close();
}
