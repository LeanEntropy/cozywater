import assert from "node:assert/strict";
import { test } from "vitest";

const { bakeWaterMaps, decodeBake, distanceJob, loadWaterMaps, shoreAt, shoreDistance } =
  await import("cozywater/bake");
const { WaterQueries } = await import("cozywater");
const rect = { x0: -16, z0: -16, sizeX: 32, sizeZ: 32 };
const turned = (x, z) => (x - 0.3) * Math.cos(0.35) + (z - 0.1) * Math.sin(0.35);

async function worst(ground, truth, density) {
  const maps = await loadWaterMaps(rect, { source: { heightmap: ground }, density });
  const q = new WaterQueries();
  q.install(maps, rect);
  let error = 0;
  for (let x = -12; x < 12; x += 0.37)
    for (let z = -12; z < 12; z += 0.41) {
      const d = truth(x, z);
      if (Math.abs(d) < 1) error = Math.max(error, Math.abs(q.shoreDistanceAt(x, z) - d));
    }
  maps.dispose();
  return error;
}

test("the waterline of an even beach lies between the samples, at any slope and density", async () => {
  const round = (x, z) => Math.hypot(x - 0.2, z + 0.4) - 9.3;
  for (const density of [1, 2])
    for (const slope of [0.08, 0.4, 1])
      for (const truth of [turned, round]) {
        const error = await worst((x, z) => -slope * truth(x, z), truth, density);
        assert.ok(error < 0.15, `${density}/m, slope ${slope}: ${error}`);
      }
});

// The plain grid distance: no depth is passed.
function grid(ground, density) {
  const w = rect.sizeX * density;
  const at = (i) => rect.x0 + (i + 0.5) / density;
  const depth = Float32Array.from(
    { length: w * w },
    (_, i) => -ground(at(i % w), at(Math.floor(i / w))),
  );
  const mask = Uint8Array.from(depth, (d) => Number(d > 0));
  return { depth, mask, w, plain: shoreDistance(mask, w, 1 / density) };
}

test("walls and steps keep the distance of the sample grid", () => {
  const shapes = {
    quay: (x, z) => (turned(x, z) > 0 ? -3 : 1),
    stairs: (x, z) => -0.15 * (Math.floor(turned(x, z) / 0.9) + 0.5),
    "wall behind a beach": (x, z) => (turned(x, z) > 0 ? -0.05 - 0.08 * turned(x, z) : 1.5),
    "land clamped to the level": (x, z) => Math.min(0, -0.3 * Math.round(turned(x, z))),
  };
  for (const [name, ground] of Object.entries(shapes))
    for (const density of [1, 2]) {
      const { depth, mask, w, plain } = grid(ground, density);
      assert.deepEqual(distanceJob({ mask, width: w, density, depth }), plain, name);
    }
});

test("a correction never moves the shore by more than about one sample", () => {
  const bumpy = (x, z) =>
    0.1 + 0.5 * Math.sin(x * 0.7) * Math.cos(z * 0.53) + 0.25 * Math.sin(x * 1.7 + z * 1.1);
  const { depth, mask, w, plain } = grid(bumpy, 1);
  const placed = shoreDistance(mask, w, 1, depth);
  let most = 0;
  placed.forEach((v, i) => {
    most = Math.max(most, (Math.abs(v - plain[i]) * 32) / 255);
  });
  assert.ok(most > 0.2 && most < 1.8, String(most));
});

test("pre-baked maps place the waterline where the sampler gives signed depth", () => {
  const water = (depth) => ({ depth, flowX: 0, flowZ: 0, sun: 1 });
  const slope = (x, z) => 0.2 * turned(x, z);
  const signed = bakeWaterMaps(rect, (x, z) => water(slope(x, z)));
  for (const res of [1, 2]) {
    const maps = decodeBake(signed, rect, res);
    const { data, width } = maps.shore.image;
    for (let i = -8; i < 8; i++) {
      // A point on the waterline.
      const x = 0.3 + (i - 0.1) * -Math.sin(0.35),
        z = 0.1 + (i - 0.1) * Math.cos(0.35);
      const d = shoreAt(data, width, x - rect.x0, z - rect.z0, 1 / res, 4);
      assert.ok(Math.abs(d) < 0.13, `${res}/m: ${d}`);
    }
    maps.dispose();
  }
});
