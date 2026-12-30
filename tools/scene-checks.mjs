import assert from "node:assert/strict";
import { pair } from "./compare-demos.mjs";

const frames = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

/** Cargo drifts with the water and the boat of the Tide scene is moored, so neither makes a wake. */
export const makesWake = (name) => !["spilled-cargo", "tide"].includes(name);

/** Texels along the shore map. The Tide scene sets its own resolution. */
export const shoreWidth = (name, size) => (name === "tide" ? 256 : size);

/** What only one scene shows, on either renderer. */
export async function checkScene(page, name) {
  if (name === "night-wake") await checkGlow(page);
  if (name === "spilled-cargo") await checkAfloat(page);
  if (name === "tide") await checkTide(page);
}

/** The glow must light up some of a paused picture, and only some. */
async function checkGlow(page) {
  await page.waitForFunction(() => window.demo.water.debugState().time > 4);
  await page.getByText("Pause", { exact: true }).click();
  const shots = [];
  for (const glow of [1, 0, 1]) {
    await page.evaluate((value) => {
      window.demo.water.look.wakeGlow = value;
    }, glow);
    await frames(page);
    shots.push((await page.screenshot()).toString("base64"));
  }
  const glowing = await page.evaluate(pair, shots.slice(0, 2));
  const same = await page.evaluate(pair, [shots[0], shots[2]]);
  console.log("Night wake glow, % of pixels", glowing.pctOver8, "paused", same.pctOver8);
  assert(glowing.pctOver8 > 0.1 && glowing.pctOver8 < 20, "Wake does not glow");
  assert(same.pctOver8 < 0.01, "Paused picture moves");
  await page.getByText("Resume", { exact: true }).click();
}

/** Every piece, however many there are, sits on the surface the water reports, and none makes a wake. */
async function checkAfloat(page) {
  for (const count of [300, 120]) {
    await page.locator("#count").fill(String(count));
    await page.waitForTimeout(1500);
    const { pieces, worst, sources } = await page.evaluate(() => {
      const { scene, water } = window.demo;
      let pieces = 0,
        worst = 0;
      scene.traverse((mesh) => {
        if (!mesh.isInstancedMesh) return;
        for (let i = 0; i < mesh.count; i++) {
          const [x, y, z] = mesh.instanceMatrix.array.slice(16 * i + 12, 16 * i + 15);
          worst = Math.max(worst, Math.abs(y - water.heightAt(x, z)));
          pieces++;
        }
      });
      return { pieces, worst, sources: water.debugState().sources.length };
    });
    console.log("Spilled cargo", { pieces, worst, sources });
    assert.equal(pieces, count);
    assert(worst < 0.35, "A piece is off the water");
    assert.equal(sources, 0);
  }
}

/** The boat of the Tide scene floats at high water and rests on the sand at low water. */
async function checkTide(page) {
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

const foamBoats = ["boat", "race"];

/** Waits until a scene shows what the pixel check looks for. */
export async function settle(page, name) {
  // The boats set out from rest. Look at them once they are fast and have a trail: 5 s in.
  if (foamBoats.includes(name))
    await page.waitForFunction(() => {
      const { water } = window.demo;
      return water.debugState().time > 5 && water.sources.field.foam.rows > 25;
    });
}

export function checkPixels(name, stats) {
  assert(stats.error === 0 && stats.deviation > 5 && stats.water > 1000, JSON.stringify(stats));
  // Slow and drifting objects make no foam, so only the shore scenes must show some.
  if (["pond-floating-box", "night-wake", "spilled-cargo"].includes(name)) return;
  // The boats have no shore, but leave foam trails.
  if (foamBoats.includes(name)) assert(stats.foam > 0, JSON.stringify(stats));
  // The thin sheet on the Tide beach is see-through.
  else
    assert(
      stats.foam > 0 &&
        (stats.sheet > 0 || name === "tide") &&
        stats.shallow > 0 &&
        stats.deep > 0,
      JSON.stringify(stats),
    );
}
