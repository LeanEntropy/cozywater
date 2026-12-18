import assert from "node:assert/strict";
import { test } from "vitest";
import { PatchInputs, patchSettings, step } from "../src/core/interactive.ts";
import { InteractiveField as ComputeField } from "../src/tsl/interactive.ts";
import { InteractiveField } from "../src/webgl2/interactive.ts";

test("interactive tiers opt out on Low and respect the 2D CFL bound", () => {
  for (const [tier, n] of Object.entries({ low: 0, medium: 192, high: 256, ultra: 256 })) {
    const grid = patchSettings({}, tier);
    assert.equal(grid.resolution, n);
    assert(grid.courant2 <= 0.45);
  }
  assert.equal(patchSettings({ resolution: 128 }, "low").resolution, 128);
  assert.equal(patchSettings({ size: 1, resolution: 512 }, "high").courant2, 0.45);
  for (const resolution of [0, NaN, 31, 1024])
    assert.throws(() => patchSettings({ resolution }, "medium"));
});

test("substeps scroll by whole texels only once, preserve fractional time and consume each splash once", () => {
  const p = { x: 0, z: 0 };
  const inputs = new PatchInputs({ follow: () => p }, "medium");
  const rows = [];
  const tick = (dt) => inputs.advance(dt, (s) => rows.push([s.shiftX, s.shiftZ, s.count]));
  inputs.splash(p, 0.1, 0.3);
  tick(step / 2);
  assert.equal(rows.length, 0);
  tick(step / 2);
  p.x = 0.07;
  tick(step);
  p.x = 0.18;
  p.z = -0.32;
  tick(2 * step);
  assert.deepEqual(rows, [
    [192, 192, 1],
    [0, 0, 0],
    [1, -2, 0],
    [0, 0, 0],
  ]);
  p.x = 200;
  tick(100);
  assert.equal(rows.length, 12);
  assert.equal(rows[4][0], 192);
  assert.throws(() => tick(NaN));
});

test("splash rebounds stay at the impact and follow the fixed clock", () => {
  const run = (batch) => {
    const p = { x: 0, z: 1 };
    const inputs = new PatchInputs({ follow: () => p }, "medium");
    assert(inputs.splash(p, 0.25, 0.5));
    p.x = 2;
    const hits = [];
    let tick = 0;
    for (let i = 0; i < 32; i += batch) {
      inputs.advance(batch * step, (s) => {
        if (s.count) hits.push([tick, ...s.sources.slice(0, 4)]);
        tick++;
      });
    }
    return hits;
  };
  assert.deepEqual(run(1), run(8));
  assert.deepEqual(run(8), [
    [0, 0, 1, 0.5, 0.25],
    [12, 0, 1, 0.5, Math.fround(0.145)],
    [24, 0, 1, 0.5, Math.fround(0.075)],
  ]);
});

test("full splash and moving-body queues take priority over rebounds", () => {
  const p = { x: 0, z: 0 };
  const inputs = new PatchInputs({ follow: () => p }, "medium");
  for (let i = 0; i < 16; i++) inputs.addDisturber({ position: () => p, radius: 0.3 });
  for (let tick = 0; tick < 24; tick++) {
    p.x += 0.01;
    for (let i = 0; i < 16; i++) assert(inputs.splash(p, 0.125, 0.5));
    inputs.advance(step, (s) => {
      assert.equal(s.count, 48);
      assert.equal(s.sources[191], 0.125);
    });
  }
});

test("moving discs interpolate, stationary discs do not pump, and contact removals reach the solver", () => {
  const p = { x: 0, z: 0 };
  const solids = new Set([{ ...p, radius: 0.2 }]);
  const inputs = new PatchInputs({ follow: () => p }, "medium", solids);
  const body = { position: () => p, radius: 0.3 };
  const handle = inputs.addDisturber(body);
  assert.throws(() => inputs.addDisturber(body));
  inputs.advance(step, (s) => {
    assert.equal(s.count, 0);
    assert.equal(s.solids, 1);
  });
  solids.clear();
  p.x = 0.5;
  const x = [];
  inputs.advance(2 * step, (s) => {
    assert.equal(s.solids, 0);
    assert.equal(s.count, 2);
    assert.equal(s.sources[3] + s.sources[7], 0);
    x.push(s.sources[0]);
  });
  assert.deepEqual(x, [0.25, 0.5]);
  handle.remove();
  assert.equal(inputs.removeDisturber(body), false);
  assert.throws(() => inputs.splash(p, Infinity, 0.1));
  assert.throws(() => inputs.splash(p, 0.1, 0));
  for (let i = 0; i < 16; i++) assert(inputs.splash(p, 0.1, 0.3));
  assert.equal(inputs.splash(p, 0.1, 0.3), false);
});

test("failed patch pass restores the host target, face, mip and XR", () => {
  const inputs = new PatchInputs({ follow: () => ({ x: 0, z: 0 }) }, "medium");
  const field = new InteractiveField(
    inputs,
    { x0: -16, z0: -16, sizeX: 32, sizeZ: 32 },
    { value: null },
  );
  const calls = [];
  const renderer = {
    xr: { enabled: true },
    getRenderTarget: () => null,
    getActiveCubeFace: () => 3,
    getActiveMipmapLevel: () => 1,
    initRenderTarget() {},
    setRenderTarget(...args) {
      calls.push(args);
    },
    render(_quad, camera) {
      // WebGLRenderer does this on the first reversed-depth draw.
      camera.updateProjectionMatrix();
      throw Error("interrupted");
    },
  };
  assert.throws(() => field.update(renderer, step), /interrupted/);
  assert.deepEqual(calls.at(-1), [null, 3, 1]);
  assert(renderer.xr.enabled);
  field.dispose();
});

test("WebGPU ping-pong uses one dispatch per tick and releases both passes and textures", () => {
  const inputs = new PatchInputs({ follow: () => ({ x: 0, z: 0 }) }, "medium");
  const field = new ComputeField(inputs, { x0: -5, z0: -5, sizeX: 10, sizeZ: 10 }, { value: null });
  const passes = [];
  const renderer = { compute: (pass) => passes.push(pass) };
  const a = field.read;
  field.update(renderer, step / 2);
  assert.equal(passes.length, 0);
  field.update(renderer, step / 2);
  const b = field.read;
  assert.notEqual(a, b);
  field.update(renderer, 3 * step);
  assert.equal(field.read, a);
  assert.equal(passes.length, 4);
  assert.equal(passes[0], passes[2]);
  assert.equal(passes[1], passes[3]);
  assert.notEqual(passes[0], passes[1]);
  let disposed = 0;
  for (const resource of [a, b, passes[0], passes[1]])
    resource.addEventListener("dispose", () => disposed++);
  field.dispose();
  assert.equal(disposed, 4);
});

test("buoyancy is opt-in, single-flight and anchored to captured texel centres", async () => {
  const follow = () => ({ x: 0, z: 0 });
  assert.equal(new PatchInputs({ follow }, "medium").samples, undefined);
  const samples = new PatchInputs({ follow, buoyancy: true, size: 192 }, "medium").samples;
  const data = new Uint16Array(16 * 16 * 4);
  data[4 * (8 * 16 + 7)] = 0x3400; // 0.25 at (-0.5, +0.5)
  samples.tick(0, 0);
  let release;
  const pending = samples.request((offset, width) => {
    assert.equal(offset, 88);
    assert.equal(width, 16);
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  samples.tick(2, -1);
  let duplicate = false;
  await samples.request(() => {
    duplicate = true;
  });
  assert.equal(duplicate, false);
  assert.equal(samples.height(0, 0), 0);
  release(data);
  await pending;
  assert.equal(samples.height(-0.5, 0.5), 0.25);
  assert.equal(samples.height(0, 0), 0.0625);
  assert.equal(samples.height(2, -1), 0);
  for (let i = 0; i < 5; i++) samples.tick(2, -1);
  assert.equal(samples.height(-0.5, 0.5), 0);
});

test("late, failed and disposed reads cannot revive ripple heights", async () => {
  const samples = new PatchInputs({ follow: () => ({ x: 0, z: 0 }), buoyancy: true }, "medium")
    .samples;
  // A 30 m patch at 192 texels reads 4 m around the centre: room for a raft's probes.
  assert.equal(samples.width, 26);
  const grid = new Uint16Array(samples.width ** 2 * 4).fill(0x3400);
  samples.tick(0, 0);
  const stale = samples.request(async () => grid);
  for (let i = 0; i < 6; i++) samples.tick(0, 0);
  await stale;
  assert.equal(samples.height(0, 0), 0);
  await samples.request(async () => grid);
  assert.equal(samples.height(0, 0), 0.25);
  assert.equal(samples.height(1.5, -1.5), 0.25);
  assert.equal(samples.height(2, 0), 0);
  samples.tick(0, 0);
  await samples.request(async () => {
    throw Error("lost");
  });
  assert.equal(samples.height(0, 0), 0);
  samples.tick(0, 0);
  const pending = samples.request(async () => grid);
  samples.dispose();
  await pending;
  assert.equal(samples.height(0, 0), 0);
});
