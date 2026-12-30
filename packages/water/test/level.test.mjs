import assert from "node:assert/strict";
import * as T from "three";
import { afterAll, test, vi } from "vitest";

const { Floater, Water } = await import("cozywater");
const { bakeWaterMaps, gzipBake, distanceJob } = await import("cozywater/bake");

// Only the painted bed needs a browser. No pixels are read here.
const pen = { createRadialGradient: () => ({ addColorStop() {} }) };
const context = new Proxy(pen, { get: (target, key) => target[key] ?? (() => {}) });
vi.stubGlobal(
  "OffscreenCanvas",
  class {
    getContext = () => context;
  },
);
afterAll(() => vi.unstubAllGlobals());

// Counts the passes a level needs. Nothing else draws without mirror, wakes and wind.
function host(extra = {}) {
  let target = null;
  const renderer = {
    draws: 0,
    properties: {},
    extensions: { has: () => true },
    xr: { enabled: false },
    getRenderTarget: () => target,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: (t) => {
      target = t;
    },
    render: () => renderer.draws++,
  };
  return {
    renderer,
    scene: new T.Scene(),
    camera: new T.PerspectiveCamera(50, 2),
    bounds: { size: 48 },
    preset: { wind: 0, windWaves: 0, swell: 0, calmRange: 0, shore: { distantSwell: 0 } },
    reflection: false,
    wake: false,
    ...extra,
    shore: { foam: { carry: false }, ...extra.shore },
  };
}
const beach = (x) => 0.08 * x;
const pause = () => new Promise((next) => setImmediate(next));
async function run(water, frames, each, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) {
    each?.(i);
    water.update(dt);
    await pause();
  }
}

/** Bakes what a moving level needs, so the frames after it are counted from a known state. */
async function prepare(water) {
  let ready = false;
  water.setLevel(water.level).then(() => {
    ready = true;
  });
  while (!ready) await run(water, 1, undefined, 0);
}

test("a tide set in every frame moves heights, depths and the waterline together", async () => {
  const water = new Water(host({ shore: { source: { heightmap: beach } } }));
  await water.ready;
  await prepare(water);
  const seen = [];
  let t = 0;
  const each = (i) => {
    t = i / 30;
    water.setLevel(0.25 * Math.sin(t));
    if (!i) return;
    // State of the frame before this call.
    const { level } = water;
    seen.push(level);
    const shore = level / 0.08;
    assert.equal(water.debugState().level, level);
    assert.ok(Math.abs(water.heightAt(-12, 3) - level) < 1e-6);
    assert.ok(Math.abs(water.depthAt(-12, 3) - (level + 0.96)) < 1e-3);
    // The map ends 4 m behind the shore.
    for (const x of [-6, -1, 0, 0.5])
      assert.ok(Math.abs(water.shoreDistanceAt(x, 3) - (shore - x)) < 0.16, `${x} at ${level}`);
  };
  await run(water, 200, each, 1 / 30);
  assert.ok(Math.max(...seen) > 0.24 && Math.min(...seen) < -0.24);
  const steps = seen.slice(1).map((v, i) => Math.abs(v - seen[i]));
  assert.ok(Math.max(...steps) < 0.02, `largest step ${Math.max(...steps)}`);
  water.dispose();
});

test("a move over time arrives when it says, a later call takes over, and a jump waits for its map", async () => {
  const h = host({ level: 1, shore: { source: { heightmap: (x) => 1 + beach(x) } } });
  const water = new Water(h);
  await water.ready;
  await prepare(water);
  let first = false,
    second = false;
  water.setLevel(3, { over: 100 }).then(() => {
    first = true;
  });
  await run(water, 30);
  assert.ok(water.level > 1 && water.level < 1.02);
  water.setLevel(1.4, { over: 1 }).then(() => {
    second = true;
  });
  await run(water, 40);
  assert.ok(first && !second && water.level > 1.2 && water.level < 1.38);
  await run(water, 40);
  assert.ok(second);
  assert.equal(water.level, 1.4);
  assert.ok(Math.abs(water.shoreDistanceAt(3, 0) - 2) < 0.1);
  // At rest nothing is drawn or baked.
  const { draws } = h.renderer;
  await run(water, 20);
  assert.equal(h.renderer.draws, draws);

  const jump = water.setLevel(4);
  water.update(1 / 60);
  assert.equal(water.level, 1.4);
  await pause();
  await run(water, 3);
  await jump;
  assert.equal(water.level, 4);
  assert.ok(Math.abs(water.depthAt(0, 0) - 3) < 1e-3);
  water.dispose();
});

test("a level that never changes costs no pass, and the maps stay the baked ones", async () => {
  const h = host({ shore: { source: { heightmap: beach } } });
  const water = new Water(h);
  await water.ready;
  const { tMap, tShore } = water.mesh.material.uniforms;
  const maps = [tMap.value, tShore.value];
  await run(water, 5);
  assert.equal(h.renderer.draws, 0);
  assert.deepEqual([tMap.value, tShore.value], maps);
  assert.ok(maps.every((m) => m.isDataTexture));
  water.dispose();
});

test("rebake shows an edit of the ground, at rest and at a changed level", async () => {
  let dug = 0;
  const heightmap = (x, z) => (Math.hypot(x - 8, z) < 4 ? 0.64 - dug : beach(x));
  const water = new Water(host({ shore: { source: { heightmap } } }));
  await water.ready;
  assert.equal(water.sample(8, 0).body, null);
  dug = 2;
  assert.equal(water.sample(8, 0).body, null);
  await water.rebake();
  assert.ok(Math.abs(water.depthAt(8, 0) - 1.36) < 0.02);
  assert.ok(water.shoreDistanceAt(8, 0) > 2);
  await prepare(water);
  const move = water.setLevel(0.3, { over: 0.2 });
  await run(water, 40);
  await move;
  dug = 3;
  await water.rebake();
  water.update(0);
  assert.equal(water.level, 0.3);
  assert.ok(Math.abs(water.depthAt(8, 0) - 2.66) < 1e-3);
  // Another resolution keeps the level.
  await water.setQuality("high");
  water.update(0);
  assert.equal(water.debugState().shoreWidth, 96);
  assert.equal(water.level, 0.3);
  assert.ok(Math.abs(water.shoreDistanceAt(0, 15) - 3.75) < 0.1);
  water.dispose();
});

test("an edit is not lost when the quality changes and returns during its bake", async () => {
  const jobs = [];
  const worker = () => ({
    postMessage(job) {
      jobs.push(() => this.onmessage({ data: distanceJob(job) }));
    },
    terminate() {},
  });
  let ground = 1;
  const water = new Water(host({ shore: { source: { heightmap: () => ground }, worker } }));
  jobs.shift()();
  await water.ready;
  ground = -1;
  const edit = water.rebake();
  await pause();
  const high = water.setQuality("high");
  await water.setQuality("medium");
  for (let i = 0; i < 6; i++) {
    jobs.shift()?.();
    await pause();
  }
  await Promise.all([edit, high]);
  assert.ok(Math.abs(water.depthAt(0, 0) - 1) < 0.02);
  assert.equal(water.debugState().shoreWidth, 48);
  water.dispose();
});

test("a floater is on the new level in the same frame and strands on dry ground", async () => {
  const water = new Water(host({ shore: { source: { heightmap: beach } } }));
  await water.ready;
  await prepare(water);
  water.setLevel(0.5, { over: 0.5 });
  const raft = new Floater(water, { radius: 0.4, tilt: 1, ease: 1 });
  await run(water, 60, () => {
    raft.update({ x: 0, z: 0 }, 0);
    assert.ok(Math.abs(raft.y - water.level) < 1e-6);
  });
  water.setLevel(-0.5, { over: 0.5 });
  await run(water, 60, () => raft.update({ x: 0, z: 0 }, 0));
  assert.equal(water.heightAt(0, 0), -Infinity);
  assert.ok(raft.y > -0.05 && raft.y < 0.1, String(raft.y));
  water.dispose();
});

test("open water moves freely, and shores without a ground refuse a new level", async () => {
  const open = new Water(host());
  await open.ready;
  await Promise.all([open.setLevel(2), pause().then(() => run(open, 2))]);
  assert.equal(open.heightAt(3, 3), 2);
  await assert.rejects(open.setLevel(NaN), /finite/);
  await assert.rejects(open.setLevel(1, { over: -1 }), /seconds/);
  open.dispose();
  await assert.rejects(open.setLevel(1), /disposed/);
  await assert.rejects(open.rebake(), /disposed/);

  const rect = { x0: 0, z0: 0, sizeX: 4, sizeZ: 4 };
  const sdf = new Float32Array(16).fill(2);
  const bytes = await gzipBake(
    bakeWaterMaps(rect, () => ({ depth: 2, flowX: 0, flowZ: 0, sun: 1 })),
  );
  const baked = `data:application/octet-stream;base64,${Buffer.from(bytes).toString("base64")}`;
  for (const source of [{ sdf, width: 4, height: 4, range: [-4, 4] }, { baked }]) {
    const water = new Water(host({ bounds: rect, shore: { source } }));
    await water.ready;
    await assert.rejects(water.setLevel(1), /heightmap or mesh/);
    sdf.fill(3);
    await water.rebake();
    assert.ok(Math.abs(water.depthAt(2, 2) - ("sdf" in source ? 3 : 2)) < 0.02);
    water.dispose();
  }
});
