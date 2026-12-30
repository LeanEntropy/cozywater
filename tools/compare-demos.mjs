import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkGpu, checkVendor } from "../examples/hardware.ts";

export const demos = ["pond-floating-box", "lake-shore-sdf", "river", "boat", "race", "tide"];

// Compare displayed sRGB samples, including tone mapping, at identical poses.
export async function compareDemos(page, base, tier, out, rain = false, expected) {
  mkdirSync(out, { recursive: true });
  const rows = [];
  for (const name of demos) {
    for (const hour of [11, 17.5]) {
      const images = [];
      const rainDelta = {};
      let reference;
      for (const backend of ["webgl2", "webgpu"]) {
        const url = new URL(`${name}/`, base);
        url.search = new URLSearchParams({
          clean: "",
          hardware: "",
          probe: "",
          fixed: "",
          tier,
          hour,
          renderer: backend,
        });
        if (expected) url.searchParams.set("gpu", expected);
        if (rain) url.searchParams.set("rain", "");
        await page.goto(url.href);
        await page.waitForFunction(() => window.demo?.water.debugState().time >= 2);
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        );
        const { gpu, vendor, outer, state, samples } = await page.evaluate(() => {
          const { gpu, renderer, water } = window.demo;
          const samples = Array.from({ length: 100 }, (_, i) => {
            const x = (i % 10) - 5,
              z = Math.floor(i / 10) - 5;
            return [
              water.sample(x, z),
              water.normalAt(x, z).toArray(),
              water.velocityAt(x, z).toArray(),
              water.shoreDistanceAt(x, z),
            ];
          });
          return {
            gpu,
            vendor: renderer.backend?.device?.adapterInfo?.vendor,
            outer: [outerWidth, outerHeight],
            state: water.debugState(),
            samples,
          };
        });
        console.log(name, backend, gpu);
        checkGpu(gpu, expected);
        assert.deepEqual(outer, [1920, 1080]);
        if (backend === "webgpu") {
          checkVendor(vendor, gpu);
          assert.deepEqual({ state, samples }, reference);
        } else {
          assert.equal(vendor, undefined);
          reference = { state, samples };
        }
        const frame = await page.screenshot();
        images.push(frame.toString("base64"));
        if (rain && name === "pond-floating-box") {
          // The scene is paused. Only changing the live rain control should move pixels.
          await page.evaluate(async () => {
            window.demo.water.look.rain = 0;
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          });
          const dry = await page.screenshot();
          const change = await page.evaluate(pair, [images.at(-1), dry.toString("base64")]);
          assert(change.mae > 0.1, `${backend} pond did not respond to rain`);
          rainDelta[backend] = change.mae;
        }
        if (name === "lake-shore-sdf" && backend === "webgpu") {
          // Six fixed poses spanning three seconds of the 3.4 s lake wave.
          for (let i = 0; i < 6; i++) {
            if (i > 0)
              await page.evaluate(async () => {
                for (let j = 0; j < 12; j++) window.demo.probe.step();
                await new Promise((done) =>
                  requestAnimationFrame(() => requestAnimationFrame(done)),
                );
              });
            writeFileSync(
              resolve(out, `runup-${tier}-${hour}-${i}.png`),
              i === 0 ? frame : await page.screenshot(),
            );
          }
        }
      }
      const { png, mae, pctOver8 } = await page.evaluate(pair, images);
      const file = `${[name, tier, hour].join("-")}.png`;
      writeFileSync(resolve(out, file), Buffer.from(png, "base64"));
      const row = { name, hour, tier, rain, rainDelta, file, mae, pctOver8 };
      rows.push(row);
      console.log(row);
    }
  }
  writeFileSync(resolve(out, `comparison-${tier}.json`), JSON.stringify(rows, null, 2));
}

async function pair(images) {
  const [left, right] = await Promise.all(
    images.map(async (data) => {
      const im = new Image();
      im.src = `data:image/png;base64,${data}`;
      await im.decode();
      return im;
    }),
  );
  const { width, height } = left;
  if (width !== right.width || height !== right.height) throw Error("Mismatched viewport");
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(left, 0, 0);
  ctx.drawImage(right, width, 0);
  const a = ctx.getImageData(0, 0, width, height).data;
  const b = ctx.getImageData(width, 0, width, height).data;
  let total = 0,
    over = 0;
  for (let i = 0; i < a.length; i += 4) {
    const r = Math.abs(a[i] - b[i]),
      g = Math.abs(a[i + 1] - b[i + 1]),
      blue = Math.abs(a[i + 2] - b[i + 2]);
    total += r + g + blue;
    if (Math.max(r, g, blue) > 8) over++;
  }
  return {
    png: canvas.toDataURL().split(",")[1],
    mae: total / (width * height * 3),
    pctOver8: (100 * over) / (width * height),
  };
}

/** The boat of the Tide scene floats at high water and rests on the sand at low water. */
export async function checkTide(page) {
  const boat = async (level) => {
    await page.locator("input[type=range]").fill(String(level));
    await page.waitForFunction((level) => Math.abs(window.demo.water.level - level) < 0.001, level);
    await page.waitForTimeout(1500);
    return page.evaluate(async () => {
      const { scene, water } = window.demo;
      const { position } = scene.getObjectByName("dinghy");
      const { x, y, z } = position;
      const wave = water.heightAt(x, z);
      await new Promise((done) => setTimeout(done, 300));
      return { y, wave, moved: Math.abs(position.y - y) };
    });
  };
  const low = await boat(-0.45),
    high = await boat(0.05);
  console.log("Tide boat", { low, high });
  assert(Math.abs(high.y - high.wave) < 0.12, "The boat does not float");
  assert(!Number.isFinite(low.wave) && low.moved < 0.002, "The boat does not rest on the sand");
  assert(high.y - low.y > 0.15, "The tide does not lift the boat");
}
