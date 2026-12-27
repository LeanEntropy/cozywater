import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Two headings per path, because the brightness of a slope depends on the view direction. The
// field follows the camera, so both stay within 10 m of the turn.
const VIEWS = {
  uturn: [
    { eye: [-3, 6, 7], target: [6, 0, -1] },
    { eye: [12, 6, -10], target: [6, 0, -1] },
  ],
  eight: [
    { eye: [-9, 6, 4], target: [-2, 0, -3.5] },
    { eye: [6, 6, -11], target: [-2, 0, -3.5] },
  ],
  straight: [
    { eye: [-6, 6, 9], target: [1, 0, 0] },
    { eye: [6, 6, -9], target: [-1, 0, 0] },
  ],
};
/** Glassy water, no swell or wind waves: the clearest view of the wake slope. */
const CALM = { calm: 1, calmRange: 0, swell: 0, windWaves: 0, rain: 0 };
const BASE = { speed: 5.6, strength: 1, preset: CALM, window: 32 };
const FRAMES = { uturn: 252, eight: 630, straight: 243 };

/** The gate's shots, then one change at a time towards what the gallery shows. */
function shots() {
  const list = [];
  const add = (name, path, tier, change = {}) =>
    list.push({
      name: `${path}-${tier}-${name}`,
      path,
      tier,
      ...BASE,
      frame: FRAMES[path],
      ...change,
    });
  for (const path of ["straight", "uturn", "eight"])
    for (const tier of ["medium", "high"]) add("calm", path, tier);
  add("calm", "uturn", "low");
  for (const tier of ["medium", "high"]) {
    add("lake", "uturn", tier, { preset: "lake" });
    add("lake", "eight", tier, { preset: "lake" });
    // Same distance along the path, so the frame grows as the speed drops.
    add("slow-2.65", "uturn", tier, { speed: 2.65, frame: 532 });
    add("slow-2.65-lake", "uturn", tier, { speed: 2.65, frame: 532, preset: "lake" });
    add("half-strength", "uturn", tier, { strength: 0.5 });
    add("gallery-boat", "uturn", tier, {
      speed: 2.65,
      frame: 532,
      strength: 0.14,
      preset: "lake",
    });
    add("window-64", "uturn", tier, { window: 64 });
  }
  return list;
}

/** Photograph the public Water at 1920 x 1080 and check that every shot shows the full wake. */
export async function photographSeams(page, url, { backends, out, gpu }) {
  assert(out, "Use --visible with --out=<directory>");
  const folder = resolve(out, "visible");
  mkdirSync(folder, { recursive: true });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(new URL("visible.html", url).href);
  const states = [];
  for (const backend of backends) {
    for (const { name, ...shot } of shots()) {
      const views = VIEWS[shot.path];
      await page.evaluate((options) => window.openShot(options), { ...shot, backend, views });
      for (const index of views.keys()) {
        const state = await page.evaluate((i) => window.showView(i), index);
        if (gpu) assert.match(state.adapter, new RegExp(gpu, "i"));
        assert.deepEqual(state.sources, [{ id: "boat", strength: shot.strength }]);
        assert.equal(state.pose.speed, shot.speed);
        assert(state.trail >= 7, `${name}: trail of ${state.trail} points`);
        const file = `${name}-${"ab"[index]}-${backend}`;
        await page.screenshot({ path: resolve(folder, `${file}.png`) });
        states.push({ file, ...shot, ...state });
      }
    }
    await page.evaluate(() => window.closeShot());
    console.log("Visible seams", backend, states.at(-1).adapter);
  }
  writeFileSync(resolve(folder, "states.json"), JSON.stringify(states, null, 1));
}
