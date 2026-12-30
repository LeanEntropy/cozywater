import assert from "node:assert/strict";
import { pair } from "./compare-demos.mjs";

const frames = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

/** What only one scene shows, on either renderer. */
export async function checkScene(page, name) {
  if (name === "night-wake") await checkGlow(page);
  if (name === "spilled-cargo") await checkAfloat(page);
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

/** Waits until a scene shows what the pixel check looks for. */
export async function settle(page, name) {
  // The boat sets out from rest. Look at it once it is fast and has a trail: 5 s in.
  if (name === "boat")
    await page.waitForFunction(() => {
      const { water } = window.demo;
      return water.debugState().time > 5 && water.sources.field.foam.rows > 25;
    });
}

export function checkPixels(name, stats) {
  assert(stats.error === 0 && stats.deviation > 5 && stats.water > 1000, JSON.stringify(stats));
  // Slow and drifting objects make no foam, so only the shore scenes must show some.
  if (["pond-floating-box", "night-wake", "spilled-cargo"].includes(name)) return;
  // The boat has no shore, but leaves a foam trail.
  if (name === "boat") assert(stats.foam > 0, JSON.stringify(stats));
  else
    assert(
      stats.foam > 0 && stats.sheet > 0 && stats.shallow > 0 && stats.deep > 0,
      JSON.stringify(stats),
    );
}
