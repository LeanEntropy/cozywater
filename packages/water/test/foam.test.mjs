import assert from "node:assert/strict";
import { test } from "vitest";
import { FOAM_WINDOW, FoamClock, foamCarry } from "../src/core/foamMap.ts";
import { presets, quality, tiers } from "../src/core/presets.ts";
import { boreFront, boreSpeed } from "../src/core/surf.ts";
import { addLace, makeFoamTexture } from "../src/webgl2/textures.ts";

const origin = { x: 0, z: 0 };

test("carried foam is off on Low and its map size is validated", () => {
  assert.equal(tiers.low.foamMap, 0);
  for (const tier of ["medium", "high", "ultra"]) assert(tiers[tier].foamMap >= 256);
  assert.equal(quality({ foamMap: 128 }).foamMap, 128);
  for (const foamMap of [-2, 63, 129, 2048, NaN]) assert.throws(() => quality({ foamMap }));
});

test("only waves that break carry foam, so lakes, ponds and rivers keep their shoreline", () => {
  for (const calm of ["lake", "river", "pond"]) assert.equal(foamCarry(presets[calm], 0), 0, calm);
  assert.equal(foamCarry(presets.sea, 0), 1);
});

test("the foam map steps once per frame, splits long frames and starts again after a pause", () => {
  const clock = new FoamClock(384);
  const steps = [];
  const go = (dt, cycles, focus = origin) => clock.advance(dt, focus, cycles, (s) => steps.push(s));
  go(1 / 60, 1);
  assert(steps[0].seed && steps[0].dt === 0);
  steps.length = 0;
  go(1 / 60, 1.01);
  assert.equal(steps.length, 1);
  assert(!steps[0].seed);
  assert(Math.abs(steps[0].rate - 0.6) < 1e-9);
  // Paused and very fast frames wait until there is a step worth taking.
  steps.length = 0;
  go(0, 1.01);
  go(1 / 240, 1.012);
  assert.equal(steps.length, 0);
  go(1 / 240, 1.014);
  assert.equal(steps.length, 1);
  assert(Math.abs(steps[0].dt - 1 / 120) < 1e-9);
  // A slow frame keeps the same speed in shorter steps.
  steps.length = 0;
  go(0.12, 1.074);
  assert.equal(steps.length, 3);
  assert(Math.abs(steps.reduce((t, s) => t + s.dt, 0) - 0.12) < 1e-9);
  assert.equal(steps[2].cycles, 1.074);
  steps.length = 0;
  go(2, 2.2);
  assert(steps.length === 1 && steps[0].seed);
  steps.length = 0;
  clock.reset();
  go(1 / 60, 2.21);
  assert(steps[0].seed);
  assert.throws(() => go(NaN, 3));
});

test("the foam window follows the camera by whole texels and hands over its old position once", () => {
  const clock = new FoamClock(256);
  const cell = FOAM_WINDOW / 256;
  const steps = [];
  const go = (dt, x, cycles) => clock.advance(dt, { x, z: -x }, cycles, (s) => steps.push(s));
  go(0.016, 0, 0);
  go(0.1, 1.234, 0.03);
  const [, first, second] = steps;
  for (const s of steps) assert(Math.abs(s.x / cell - Math.round(s.x / cell)) < 1e-9);
  assert.deepEqual([first.fromX, second.fromX], [0, first.x]);
  assert(Math.abs(first.x - 1.234) <= cell / 2);
});

test("the sheet moves at the speed of its front, up and back", () => {
  for (let age = 0.01; age < 2; age += 0.013) {
    const at = (a) => boreFront(a, 0.9, 1.1, 0.625);
    const { peak } = at(age);
    if (Math.abs(age - peak) < 0.002 || Math.abs(age - 2.3 * peak) < 0.002) continue;
    const slope = (at(age + 1e-5).front - at(age - 1e-5).front) / 2e-5;
    assert(Math.abs(boreSpeed(age, 0.9, 1.1, 0.625) - slope) < 1e-3, `age ${age}`);
  }
  assert.equal(boreSpeed(-0.1, 1, 1, 0.6), 0);
  assert.equal(boreSpeed(0.1, 1, 0, 0.6), 0);
});

test("foam lace keeps the asked share of the sheet, in connected strands, and leaves the rest", () => {
  const tex = makeFoamTexture();
  const { width: n, data } = tex.image;
  const before = data.slice();
  addLace(tex);
  const { version } = tex;
  addLace(tex);
  assert.equal(tex.version, version, "baked once");
  for (let i = 0; i < data.length; i++) if (i % 4 !== 3) assert.equal(data[i], before[i]);
  for (const share of [0.2, 0.35, 0.5, 0.8]) {
    const on = Uint8Array.from({ length: n * n }, (_, i) => data[4 * i + 3] > 255 * (1 - share));
    const count = on.reduce((a, b) => a + b, 0);
    assert(Math.abs(count / (n * n) - share) < 0.02);
    // Share of the foam in its largest connected piece, on the repeating tile.
    let largest = 0;
    for (let s = 0; s < on.length; s++) {
      if (!on[s]) continue;
      const stack = [s];
      on[s] = 0;
      let size = 0;
      while (stack.length) {
        const i = stack.pop();
        size++;
        const x = i % n,
          y = (i - x) / n;
        for (const j of [
          y * n + ((x + 1) % n),
          y * n + ((x + n - 1) % n),
          ((y + 1) % n) * n + x,
          ((y + n - 1) % n) * n + x,
        ])
          if (on[j]) {
            on[j] = 0;
            stack.push(j);
          }
      }
      largest = Math.max(largest, size);
    }
    assert(largest > 0.85 * count, `${share}: ${largest / count}`);
  }
  tex.dispose();
});
