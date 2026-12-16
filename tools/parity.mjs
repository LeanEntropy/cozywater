import { chromium } from "playwright";
import { build, preview } from "vite";
import { resolve } from "node:path";
import assert from "node:assert/strict";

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
  assert.deepEqual(issues, []);
  assert.equal(data.count, 4096);
  for (const [i, tolerance] of [0.0001, 0.005, 0.0001, 0.001].entries()) {
    assert(
      data.errors[i] <= tolerance,
      "CPU / GLSL mismatch in " + ["depth", "swell", "distance", "phase"][i],
    );
  }
} finally {
  await browser?.close();
  await server.close();
}
