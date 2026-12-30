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

/** Moves a paused scene on by 0.05 s at a time without drawing every step, as the software renderer
 * of the CI runner draws only a few frames a second. Stops at a water level or after some seconds. */
function advance(page, { level, seconds = 0 }) {
  return page.evaluate(
    async ([level, steps]) => {
      const { probe, water } = window.demo;
      for (let i = 0; i < steps; i++) {
        if (level !== null && Math.abs(water.level - level) < 0.001) return true;
        const before = water.level;
        probe.step();
        // Water that stands still waits for the worker to hand over the shore of the next level.
        const waits = level !== null && water.level === before;
        if (waits || i % 10 === 9) await new Promise((done) => setTimeout(done, 20));
      }
      return level === null;
    },
    [level ?? null, level === undefined ? Math.round(seconds * 20) : 2000],
  );
}

/** Moves a paused scene on to a time, if it is not there yet. */
async function reach(page, time) {
  const now = await page.evaluate(() => window.demo.water.debugState().time);
  await advance(page, { seconds: Math.max(0, time - now) });
}

const button = (page, name) => page.getByText(name, { exact: true }).click();

/** What only one scene shows, on either renderer. */
export async function checkScene(page, name) {
  if (name === "night-wake") await checkGlow(page);
  if (name === "spilled-cargo") await checkAfloat(page);
  if (name === "tide") await checkTide(page);
  if (name === "dry-boat") await checkLid(page);
}

/** The glow must light up some of a paused picture, and only some. */
async function checkGlow(page) {
  await button(page, "Pause");
  await reach(page, 4);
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
  await button(page, "Resume");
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
  await button(page, "Pause");
  const read = () =>
    page.evaluate(() => {
      const { scene, water } = window.demo;
      const { x, y, z } = scene.getObjectByName("dinghy").position;
      return { y, wave: water.heightAt(x, z) };
    });
  const boat = async (level) => {
    await page.locator("input[type=range]").fill(String(level));
    assert(await advance(page, { level }), `The water does not reach ${level} m`);
    await advance(page, { seconds: 1.5 });
    const before = await read();
    await advance(page, { seconds: 0.3 });
    return { ...before, moved: Math.abs((await read()).y - before.y) };
  };
  const low = await boat(-0.45),
    high = await boat(0.05);
  console.log("Tide boat", { low, high });
  assert(Math.abs(high.y - high.wave) < 0.12, "The boat does not float");
  assert(!Number.isFinite(low.wave) && low.moved < 0.002, "The boat does not rest on the sand");
  assert(high.y - low.y > 0.15, "The tide does not lift the boat");
  await button(page, "Resume");
}

/** The lid of the Dry boat scene keeps water out of the boat and changes nothing else in the picture. */
async function checkLid(page) {
  await button(page, "Pause");
  const shots = [];
  for (const lid of [true, false, true]) {
    await page.locator("#lid").setChecked(lid);
    await frames(page);
    shots.push((await page.screenshot({ clip: await waterOnly(page) })).toString("base64"));
  }
  const flooded = await page.evaluate(pair, shots.slice(0, 2));
  const same = await page.evaluate(pair, [shots[0], shots[2]]);
  console.log("Dry boat lid, % of pixels", flooded.pctOver8, "paused", same.pctOver8);
  assert(flooded.pctOver8 > 0.1 && flooded.pctOver8 < 20, "The lid does not keep the water out");
  assert(same.pctOver8 < 0.01, "Paused picture moves");
  await button(page, "Resume");
}

/** The picture above the controls, which show the state of the lid. */
const waterOnly = (page) =>
  page.evaluate(() => {
    const { top } = document.querySelector("footer").getBoundingClientRect();
    return { x: 0, y: 0, width: innerWidth, height: Math.floor(top) };
  });

const foamBoats = ["boat", "race"];

/** Waits until a scene shows what the pixel check looks for. */
export async function settle(page, name) {
  // The boats set out from rest. Look at them once they are fast and have a trail: 5 s in.
  if (!foamBoats.includes(name)) return;
  await button(page, "Pause");
  await reach(page, 5.1);
  const rows = await page.evaluate(() => window.demo.water.sources.field.foam.rows);
  assert(rows > 25, `${name} has no foam trail`);
  await button(page, "Resume");
}

export function checkPixels(name, stats) {
  assert(stats.error === 0 && stats.deviation > 5 && stats.water > 1000, JSON.stringify(stats));
  // Slow and drifting objects make no foam, so only the shore scenes must show some.
  if (["pond-floating-box", "night-wake", "spilled-cargo", "dry-boat"].includes(name)) return;
  // The boats have no shore, but leave foam trails.
  if (foamBoats.includes(name)) assert(stats.foam > 0, JSON.stringify(stats));
  // The thin sheet on the Tide beach is see-through.
  else
    assert(
      stats.foam > 0 && (stats.sheet > 0 || name === "tide") && stats.shallow > 0 && stats.deep > 0,
      JSON.stringify(stats),
    );
}
