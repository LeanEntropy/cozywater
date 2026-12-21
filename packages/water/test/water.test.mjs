import assert from "node:assert/strict";
import { test, vi } from "vitest";

test("rectangular water bake keeps bank depth, dry mask and downstream flow in CPU samples", async () => {
  const { bakeWaterMap, WaterMapCPU } = await import("cozywater/bake");
  const { waterAt } = await import("cozywater/bake");
  const rect = { x0: -3, z0: -5, sizeX: 6, sizeZ: 10 };
  const tex = bakeWaterMap(
    rect,
    6,
    (x, z) => ({ depth: x < 0 ? 0 : 5 + z, flowX: 0, flowZ: -1, sun: 1 }),
    10,
  );
  const map = WaterMapCPU.fromTexture(tex, rect, 8);
  const body = {
    id: "test",
    priority: 1,
    level: 0,
    depthAt: (x, z) => map.sample(x, z).depth,
    flowAt: (x, z) => [0, map.sample(x, z).flowZ],
    flowSpeed: () => 1.05,
    swellAmp: () => 0,
  };
  assert.equal(waterAt([body], -1, 0, 0).body, null);
  assert.equal(map.sample(1, 0).flowX, 0);
  assert.equal(map.sample(20, 0).flowZ, 0);
  assert.ok(Math.abs(waterAt([body], 1, 1, 0).depth - 6) < 0.02);
  assert.ok(Math.abs(waterAt([body], 1, -4.5, 0).depth - 0.5) < 0.02);
  assert.equal(waterAt([body], 1, 4.5, 0).depth, 8);
  assert.equal(waterAt([body], 1, 1, 0).flowZ, -1.05);
  tex.dispose();
});
test("first reflection clips at water level with either depth convention", async () => {
  const { PerspectiveCamera, Vector3 } = await import("three");
  const { PlanarReflection } = await import("cozywater/debug");
  let reverse = false;
  const renderer = {
    getRenderTarget() {},
    setRenderTarget() {},
    shadowMap: {},
    state: { buffers: { depth: { setMask() {} } } },
    clear() {},
    render(scene, view) {
      assert.equal(view.reversedDepth, reverse);
    },
  };
  const mirror = new PlanarReflection();
  for (const level of [0, 2])
    for (const yaw of [0, 0.5, 3.4])
      for (const pitch of [0.035, 0.19, 0.42])
        for (const eye of [0.25, 4, 12]) {
          const camera = new PerspectiveCamera(55, 2, 0.12, 6000);
          camera.position.set(17, level + eye, 23);
          camera.rotation.set(-pitch, yaw, 0, "YXZ");
          camera.updateMatrixWorld();
          mirror.level = level;
          const forward = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
          const points = [-1, 0, 1].map((h) =>
            camera.position
              .clone()
              .addScaledVector(forward, 30)
              .setY(level + h),
          );
          const measure = () => points.map((p) => p.clone().project(mirror.camera).z);
          reverse = false;
          mirror.render(renderer, {}, camera);
          const ordinary = measure();
          assert(ordinary[0] < -1 && ordinary[2] > -1 && Math.abs(ordinary[1] + 1) < 1e-8);
          reverse = true;
          camera._reversedDepth = true;
          camera.updateProjectionMatrix();
          mirror.render(renderer, {}, camera);
          const rev = measure();
          assert(rev[0] > 1 && rev[2] < 1);
          for (let i = 0; i < 3; i++) assert(Math.abs(rev[i] - (1 - ordinary[i]) / 2) < 1e-8);
        }
  mirror.dispose();
});

import {
  boreFoam,
  boreFront,
  runUp,
  shoreAt,
  shoreDistance,
  shoreField,
  shoreWave,
  surfWave,
} from "cozywater/bake";

test("shore EDT matches brute-force distances on both sides including islands and empty rows", () => {
  const w = 13,
    h = 8,
    wet = Uint8Array.from({ length: w * h }, (_, i) => Number(i % w < 3 || i === 54 || i >= w * 7));
  for (const step of [1, 0.5]) {
    const field = shoreDistance(wet, w, step);
    wet.forEach((value, i) => {
      const x = i % w,
        z = Math.floor(i / w);
      let distance = Infinity;
      wet.forEach((v, j) => {
        if (v !== value)
          distance = Math.min(distance, Math.hypot(x - (j % w), z - Math.floor(j / w)));
      });
      const d = Math.max(-4, Math.min(28, (value ? 1 : -1) * (distance - 0.5) * step));
      assert.ok(Math.abs(shoreAt(field, w, (x + 0.5) * step, (z + 0.5) * step, step) - d) < 0.064);
    });
    assert.ok(Math.abs(shoreAt(field, w, 3 * step, 0.5 * step, step)) < 0.064);
  }
  assert.equal(shoreAt(shoreDistance(new Uint8Array(4), 2), 2, 1, 1), -4);
  assert.equal(shoreAt(shoreDistance(new Uint8Array(4).fill(1), 2), 2, 1, 1), 28);
});

test("shore wave run-up varies along a bank over 20 seconds", () => {
  const traces = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 201 }, (_, j) => shoreWave(-100, 300 + i * 5, j / 36).run),
  );
  const normalized = traces.map((row) => {
    const mean = row.reduce((a, b) => a + b) / row.length;
    const size = Math.hypot(...row.map((x) => x - mean));
    assert.ok(size > 1);
    return row.map((x) => (x - mean) / size);
  });
  const pairs = normalized.flatMap((a, i) =>
    normalized.slice(i + 1).map((b) => a.reduce((s, x, j) => s + x * b[j], 0)),
  );
  assert.ok(Math.max(...pairs) < 0.95, JSON.stringify(pairs));
  assert.ok(pairs.reduce((s, x) => s + Math.abs(x), 0) / pairs.length < 0.5);
});
test("surf crests travel shoreward, vary in height and each bore runs over the last backwash", () => {
  const shape = {
    cycles: 0,
    rate: (2 * Math.PI * 2.6) / 14,
    incidence: 1,
    variation: 1,
    crowding: 0.625,
  };
  // Every crest found offshore is nearer the waterline a moment later: it never pulses in place.
  const crests = (cycles) => {
    const h = [];
    for (let sd = 1; sd <= 30; sd += 0.02)
      h.push([sd, surfWave(3, -12, sd, 0.4 + 0.3 * sd, 0, 0.15, 40, { ...shape, cycles }).height]);
    return h
      .filter((v, i) => i > 0 && i < h.length - 1 && v[1] > h[i - 1][1] && v[1] >= h[i + 1][1])
      .map((v) => v[0]);
  };
  for (const start of [10, 10.3, 17.6]) {
    const later = crests(start + 0.1);
    const now = crests(start).filter((sd) => sd > 2.5 && sd < 28);
    assert.ok(now.length >= 1);
    for (const sd of now)
      assert.ok(
        later.some((d) => d < sd - 0.15 && d > sd - 2.5),
        `${sd}: ${later}`,
      );
  }
  // Successive bores differ in height (wave groups and per-wave variation).
  const energies = Array.from({ length: 12 }, (_, i) => {
    const [newest] = runUp(3, -12, 1, 0, { ...shape, cycles: 20 + i + 0.5 });
    return newest.energy;
  });
  const mean = energies.reduce((a, b) => a + b) / energies.length;
  assert.ok(Math.hypot(...energies.map((e) => e - mean)) / Math.sqrt(12) > 0.08);
  // A new uprush overtakes the previous bore while that one is still draining.
  let overrun = 0;
  for (let i = 0; i < 400; i++) {
    const [newest, previous] = runUp(3, -12, 1.1, 0, { ...shape, cycles: 30 + i / 100 });
    if (newest.age < newest.peak && previous.age > previous.peak && previous.front > 0) {
      if (newest.front > previous.front) overrun++;
      assert.ok(previous.front <= previous.mark + 1e-9);
    }
    for (const bore of [newest, previous]) assert.ok(bore.mark <= 1.1 * bore.energy + 1e-9);
  }
  assert.ok(overrun > 20, `overrun samples: ${overrun}`);
  // No wind and no swell: no crests and no run-up.
  assert.equal(surfWave(3, -12, 2, 1, 0, 0, 14, shape).height, 0);
  assert.ok(runUp(3, -12, 0, 0, shape).every((bore) => bore.front === 0));
});
test("bore foam grows from nothing, then only fades, without a step at the turn or the arrival", () => {
  for (const energy of [0.3, 0.6, 0.9, 1.3]) {
    const { peak } = boreFront(0, energy, 1.14, 0.625);
    assert.equal(boreFoam(0, peak), 0);
    // One 60 Hz frame of a 2.6 s wave. A bore half as strong is born in proportionally less time.
    const frame = 1 / 60 / 2.6;
    let last = 0,
      top = 0;
    for (let age = frame; age < 3; age += frame) {
      const foam = boreFoam(age, peak);
      assert.ok(Math.abs(foam - last) < (0.06 * 0.65) / Math.min(0.65, peak), `${energy} ${age}`);
      if (age > 0.3 * peak) assert.ok(foam <= last + 1e-9 || last < top, `${energy} ${age}`);
      top = Math.max(top, foam);
      last = foam;
    }
    assert.ok(top > 0.75 && top <= 1);
    assert.equal(boreFoam(2.31 * peak, peak), 0);
  }
  assert.equal(boreFoam(0.5, 0), 0);
});
test("shore curvature favours headlands over coves and preserves distance", () => {
  const mask = Uint8Array.from({ length: 41 ** 2 }, (_, i) =>
    Number(Math.hypot((i % 41) - 20, Math.floor(i / 41) - 20) > 6),
  );
  for (const sign of [1, -1]) {
    const d = shoreDistance(
      mask.map((x) => (sign > 0 ? x : 1 - x)),
      41,
    );
    const field = shoreField(d, 41, 1);
    assert.ok(sign * (field[4 * (20 * 41 + 26) + 3] - 128) > 0);
    assert.equal(shoreAt(field, 41, 26, 20, 1, 4), shoreAt(d, 41, 26, 20));
  }
});

test("water shader hooks compose in registration order and reject missing or ambiguous anchors", async () => {
  const { extendShader, inject } = await import("cozywater/debug");
  const marker = "// cozywater:afterColor";
  const one = extendShader(marker, "afterColor", "first");
  assert.equal(extendShader(one, "afterColor", "second"), "first\nsecond\n" + marker);
  assert.throws(() => extendShader(one, "foam", "foam"), /Missing/);
  assert.throws(() => extendShader(marker + marker, "afterColor", "duplicate"), /ambiguous/);
  assert.throws(() => inject("", "#include <opaque_fragment>", "code"), /Missing/);
});
test("independent shores own their uniforms, contacts and terrain hooks", async () => {
  const { createShore } = await import("cozywater");
  const make = (x0) => createShore({ x0, z0: 2, sizeX: 8, sizeZ: 16 });
  const a = make(-3),
    b = make(4);
  a.contacts.stamps.push([0, 0, 0.5]);
  a.shoreUniforms.shoreCycle.value.x = 2;
  assert.equal(b.contacts.stamps.length, 0);
  assert.equal(b.shoreUniforms.shoreCycle.value.x, 0);
  const shader = {
    uniforms: {},
    vertexShader: "#include <begin_vertex>",
    fragmentShader: "#include <opaque_fragment>",
  };
  a.bankFilm(shader);
  assert.deepEqual(shader.uniforms.shoreRect.value.toArray(), [-3, 2, 0.125, 0.0625]);
  assert.match(shader.fragmentShader, /swashBody/);
  assert.throws(() => b.bankFilm({ ...shader, vertexShader: "" }), /begin_vertex/);
  a.contacts.dispose();
  b.contacts.dispose();
});
test("floater follows the host height function in world coordinates and eases each axis", async () => {
  const { QuadFloater: Floater } = await import("cozywater");
  const f = new Floater((x, z, t) => x + 2 * z + t, { radius: 1, tilt: 0.8, ease: 0.5 });
  f.update(2, 3, 0, 4);
  assert.equal(f.y, 6);
  assert.equal(f.pitch, Math.atan(-2) * 0.4);
  assert.equal(f.roll, Math.atan(1) * 0.4);
});
test("mirror layers and detail toggles are per reflection", async () => {
  const { PlanarReflection } = await import("cozywater/debug");
  const r = new PlanarReflection(0.5, true, [0, 5], 5);
  assert.equal(r.camera.layers.mask, 33);
  r.detail = false;
  assert.equal(r.camera.layers.mask, 1);
  r.detail = true;
  assert.equal(r.camera.layers.mask, 33);
  r.dispose();
});

const { bakeWaterMaps, decodeBake, fetchBake, workerBake, gzipBake, loadWaterMaps, distanceJob } =
  await import("cozywater/bake");
const { WaterQueries } = await import("cozywater");
const { WakeSources } = await import("cozywater");
const bounds = { x0: -3, z0: 4, sizeX: 6, sizeZ: 8 };
const fieldFixture = () =>
  bakeWaterMaps(bounds, (x, z) => ({ depth: x > 0 ? z - 3 : 0, flowX: 1, flowZ: 0, sun: 0.5 }));

test("water bake validates both shore resolutions and preserves the CPU flow, depth and shoreline", () => {
  const bytes = fieldFixture();
  assert.equal(bytes.length, 432);
  assert.throws(() => decodeBake(bytes.slice(1), bounds, 1), /Invalid water map/);
  assert.throws(() => decodeBake(bytes, bounds, 3), /resolution/);
  assert.throws(() => decodeBake(bytes, { ...bounds, sizeX: 1.5 }, 1), /bounds/);
  for (const res of [1, 2]) {
    const maps = decodeBake(bytes, bounds, res);
    const queries = new WaterQueries({
      id: "lake",
      level: 1,
      priority: 1,
      flowSpeed: () => 1.2,
      swellAmp: () => 0,
    });
    assert.throws(() => queries.shoreDistanceAt(0, 5), /not ready/);
    queries.install(maps, bounds);
    assert.throws(() => queries.install(maps, bounds), /installed/);
    assert.equal(queries.sample(-1, 7).body, null);
    assert.equal(queries.heightAt(1, 7), 1);
    assert.ok(Math.abs(queries.depthAt(1, 7) - 4) < 0.02);
    assert.deepEqual(queries.velocityAt(1, 7).toArray(), [1.2, 0]);
    assert.deepEqual(queries.normalAt(1, 7).toArray(), [0, 1, 0]);
    assert.ok(Math.abs(queries.shoreDistanceAt(1, 7) - 1) < 0.064);
    assert.ok(Math.abs(queries.shoreDistanceAt(-1, 7) + 1) < 0.064);
    assert.equal(maps.shore.image.width, res * 6);
    maps.dispose();
  }
});

test("compressed URL and worker return the same bake and workers terminate on errors", async () => {
  const { gunzipSync } = await import("node:zlib");
  const bytes = fieldFixture();
  const packed = await gzipBake(bytes);
  assert.deepEqual(new Uint8Array(gunzipSync(packed)), bytes);
  const baked = "data:application/octet-stream;base64," + Buffer.from(packed).toString("base64");
  const data = await fetchBake(baked);
  const maps = await loadWaterMaps(bounds, { source: { baked }, density: 2 });
  assert.equal(maps.shore.image.height, 16);
  maps.dispose();
  assert.deepEqual(data, bytes);
  let stops = 0;
  const worker = {
    terminate() {
      stops++;
    },
  };
  const result = workerBake(worker);
  worker.onmessage({ data });
  assert.equal(await result, data);
  const failure = workerBake(worker);
  worker.onerror({ message: "bad bake" });
  await assert.rejects(failure, /bad bake/);
  assert.equal(stops, 2);
});

test("body priority, removal and orbital velocity use the same wave set", () => {
  const q = new WaterQueries();
  const base = {
    id: "sea",
    level: 0,
    priority: 10,
    depthAt: () => 10,
    flowAt: () => [0, 0],
    flowSpeed: () => 0,
    swellAmp: () => 1,
    swellWaves: () => [{ amp: 0.2, length: 2 * Math.PI, dirDeg: 0, phase: Math.PI / 2 }],
  };
  q.addBody(base);
  assert.throws(() => q.addBody({ ...base, id: "another" }), /share priority/);
  assert.throws(() => q.addBody({ ...base, priority: 20 }), /duplicate body/);
  const top = q.addBody({
    ...base,
    id: "stream",
    priority: 40,
    level: 4,
    depthAt: (x) => (x > 0 ? 1 : 0),
  });
  assert.equal(q.sample(1, 0).body, "stream");
  assert.equal(q.sample(-1, 0).body, "sea");
  top.remove();
  top.remove();
  assert.equal(q.sample(1, 0).body, "sea");
  assert.ok(Math.abs(q.heightAt(0, 0) - 0.2) < 1e-7);
  assert.ok(Math.abs(q.velocityAt(0, 0).x - 0.15 * Math.sqrt(9.81)) < 1e-7);
  assert.ok(Math.abs(q.normalAt(1, 0).length() - 1) < 1e-7);
  q.clear();
  assert.equal(q.depthAt(0, 0), 0);
});

test("contact handles invalidate a stationary window and preserve overlapping foam", async () => {
  const { createShore } = await import("cozywater");
  const shore = createShore(bounds),
    maps = decodeBake(fieldFixture(), bounds, 1);
  shore.shoreUniforms.tShore.value = maps.shore;
  const c = shore.contacts;
  const pixels = c.contactUniforms.tContact.value.image.data;
  const peak = () => {
    c.updateContacts(0, 7, 0, () => {});
    return pixels.reduce((a, b) => Math.max(a, b), 0);
  };
  const at = { x: 1, z: 7, radius: 0.45 };
  assert.throws(() => c.addObstacle({ ...at, radius: -1 }), /Invalid/);
  const small = c.addObstacle(at, { foam: 0.25 });
  const large = c.addObstacle(at);
  assert.equal(peak(), 255);
  large.remove();
  large.remove();
  assert.equal(peak(), 64);
  small.remove();
  assert.equal(peak(), 0);
  maps.dispose();
  c.dispose();
});

test("mooring swing and slow heave emit a faint packet without height discontinuities", () => {
  const w = new WakeSources(64);
  let pose = { x: 0, z: 0 };
  w.addWakeSource({ pose: () => pose, footprint: "box", reserved: true });
  const tick = (t) => w.update(0, 0, t, () => ({ x: 0, z: 0 }));
  const [first] = w.field.inputs.packets.value;
  tick(0);
  pose = { x: 0, z: 0, y: 4 };
  tick(0.1);
  assert.equal(first.w, 0);
  pose = { x: 0.018, z: 0, y: 4.005 };
  tick(0.2);
  assert.ok(first.w > 0 && first.w < 0.1);
  w.dispose();
});

test("box rings respond to heave and travel, detach, decay and reset on jumps", async () => {
  const T = await import("three");
  const w = new WakeSources(64),
    object = new T.Object3D();
  w.addWakeSource({ object, footprint: "box", reserved: true });
  const tick = (t) => w.update(0, 0, t, () => ({ x: 0, z: 0 }));
  const [first, second] = w.field.inputs.packets.value;
  tick(0);
  tick(0.1);
  assert.equal(first.w, 0);
  object.position.y = 0.025;
  tick(0.2);
  assert.ok(first.w > 0);
  object.position.x = 0.1;
  tick(0.3);
  assert.equal(first.x, 0);
  assert.ok(first.z > 0);
  tick(0.7);
  tick(1.1);
  object.position.x = 0.25;
  tick(1.2);
  assert.equal(first.x, 0.25);
  assert.ok(second.w > 0);
  for (let i = 13; i <= 30; i++) tick(i / 10);
  assert.equal(first.w, 0);
  assert.equal(second.w, 0);
  object.position.x = 60;
  tick(3.1);
  assert.equal(first.w, 0);
  w.dispose();
});

test("object wakes use world motion, remove safely and retain their own shape after ranking", async () => {
  const T = await import("three");
  const parent = new T.Group(),
    object = new T.Object3D(),
    w = new WakeSources(64);
  parent.add(object);
  const flow = () => ({ x: 1, z: 0 });
  const a = w.addWakeSource({ id: "box", object, footprint: "box", radius: 0.6 });
  assert.throws(() => w.addWakeSource({ id: "box", object }), /Duplicate/);
  const b = w.addWakeSource({ pose: () => ({ x: 1, z: 2 }), radius: 0.3, reserved: true });
  w.update(0, 0, 0, flow);
  parent.position.x = 0.25;
  parent.rotation.y = Math.PI / 2;
  w.update(0, 0, 0.25, flow);
  const box = w.field.lastRank.kept.find((s) => s.id === "box");
  assert.equal(box.speed, 0);
  assert.equal(box.x, 0.25);
  const [circle, crate] = w.field.mat.uniforms.shape.value;
  assert.deepEqual([circle.x, crate.x], [-1, 0]);
  assert.ok(Math.abs(crate.y - 1) < 1e-6 && Math.abs(crate.z) < 1e-6);
  // Sideways motion must not turn the waterline away from the box.
  parent.position.z = 0.25;
  w.update(0, 0, 0.4, flow);
  assert.ok(Math.abs(crate.y - 1) < 1e-6 && Math.abs(crate.z) < 1e-6);
  a.remove();
  b.remove();
  a.remove();
  w.update(0, 0, 0.5, flow);
  assert.equal(w.field.drawn.length, 0);
  w.dispose();
});

test("heightmap and transformed overlapping shore triangles give the same half-metre field", async () => {
  const T = await import("three");
  const surface = new T.PlaneGeometry(3, 8).rotateX(-Math.PI / 2);
  const island = new T.Mesh(surface);
  island.position.set(-1.5, 2, 8);
  const bottom = new T.Mesh(new T.PlaneGeometry(6, 8).rotateX(-Math.PI / 2));
  bottom.position.set(0, -3, 8);
  const flow = () => [0, -1.5],
    shade = () => 0.5;
  const options = { level: 1, flowScale: 2, flow, shade };
  const mesh = await loadWaterMaps(bounds, {
    ...options,
    source: { mesh: [island, bottom], resolution: 0.5 },
  });
  let terminated = 0;
  const worker = () => ({
    postMessage(job, transfer) {
      this.onmessage({ data: distanceJob(structuredClone(job, { transfer })) });
    },
    terminate() {
      terminated++;
    },
  });
  const heightmap = await loadWaterMaps(bounds, {
    ...options,
    source: { heightmap: (x) => (x < 0 ? 2 : -3) },
    density: 2,
    worker,
  });
  assert.equal(terminated, 1);
  assert.equal(mesh.cpu.res, 12);
  assert.deepEqual(mesh.cpu.data, heightmap.cpu.data);
  assert.deepEqual(mesh.shore.image.data, heightmap.shore.image.data);
  assert.equal(mesh.cpu.sample(-1, 6).depth, 0);
  assert.ok(Math.abs(mesh.cpu.sample(1, 6).depth - 4) < 0.02);
  assert.ok(Math.abs(mesh.cpu.sample(1, 6).flowZ + 0.75) < 0.005);
  assert.ok(Math.abs(mesh.cpu.sample(1, 6).sun - 0.5) < 0.005);
  for (const obj of [island, bottom]) {
    obj.material.dispose();
    obj.geometry.dispose();
  }
  heightmap.dispose();
  mesh.dispose();
});

test("signed distance input preserves a measured shelf and rejects inconsistent flow or bounds", async () => {
  const rect = { x0: 0, z0: 0, sizeX: 2, sizeZ: 1 };
  for (const sdf of [new Float32Array([-2, 3]), new Uint8Array([0, 255])]) {
    const source = { sdf, width: 2, height: 1, range: [-2, 3] };
    const maps = await loadWaterMaps(rect, { source });
    const q = new WaterQueries();
    q.install(maps, rect);
    assert.ok(Math.abs(q.shoreDistanceAt(0.5, 0.5) + 2) < 0.064);
    assert.ok(Math.abs(q.shoreDistanceAt(1.5, 0.5) - 3) < 0.064);
    assert.ok(Math.abs(q.depthAt(1.5, 0.5) - 3) < 0.02);
    await assert.rejects(loadWaterMaps(rect, { source: { ...source, height: 2 } }), /grid/);
    maps.dispose();
  }
  await assert.rejects(loadWaterMaps(rect, { flow: () => [2, 0] }), /flow/);
  await assert.rejects(loadWaterMaps(rect, { source: { heightmap: () => NaN } }), /sample/);
  const open = await loadWaterMaps(rect);
  assert.equal(open.cpu.sample(1, 0.5).depth, 8);
  open.dispose();
});

test("Water owns a pending map even if disposed before its worker finishes", async () => {
  const { WaterRenderer: Water } = await import("cozywater");
  const { createShore } = await import("cozywater");
  for (const early of [true, false]) {
    const maps = decodeBake(fieldFixture(), bounds, 1);
    const sources = new WakeSources(64);
    const shore = createShore(bounds);
    const controls = { wakeGain: { value: 1 }, showWake: { value: false } };
    const water = new Water({
      bounds: bounds,
      shore,
      map: Promise.resolve(maps),
      sources,
      controls,
      reflection: { width: 384, layers: [0] },
      depthFoam: () => false,
    });
    const owned = [
      maps.tex,
      maps.shore,
      sources.field.target,
      shore.contacts.contactUniforms.tContact.value,
      water.mesh.geometry,
      water.mesh.material,
      water.reflection.target,
    ];
    const stops = owned.map(() => 0);
    owned.forEach((resource, i) => resource.addEventListener("dispose", () => stops[i]++));
    if (early) water.dispose();
    await water.ready;
    assert.equal(water.queries.ready, !early);
    if (!early) {
      assert.equal(water.mesh.material.uniforms.tMap.value, maps.tex);
      assert.equal(water.mesh.material.uniforms.tShore.value, maps.shore);
      assert.ok(Math.abs(water.depthAt(1, 7) - 4) < 0.02);
      assert.ok(water.shoreDistanceAt(-1, 7) < 0);
      const handle = water.addWakeSource({ pose: () => ({ x: 1, z: 7 }) });
      sources.update(1, 7, 0, () => ({ x: 0, z: 0 }));
      assert.equal(sources.field.drawn.length, 1);
      handle.remove();
    }
    water.dispose();
    water.dispose();
    assert.deepEqual(
      stops,
      owned.map(() => 1),
    );
    assert.equal(water.queries.ready, false);
  }
});

const cw = await import("cozywater");
const ThreeWater = await import("three");
function waterHost(extra = {}) {
  return {
    scene: new ThreeWater.Scene(),
    renderer: {},
    camera: new ThreeWater.PerspectiveCamera(50, 2),
    bounds: { size: 12 },
    reflection: false,
    wake: false,
    ...extra,
  };
}

test("CozyWater presets own independent shore controls and interpolate angles across north", () => {
  const lake = cw.resolvePreset("lake");
  lake.shore.period = 2;
  assert.equal(cw.presets.lake.shore.period, 3.4);
  assert.ok(cw.calmAt(lake, 17.5) > lake.calm);
  assert.ok(cw.calmAt(lake, 52.5) < lake.calm);
  const a = cw.resolvePreset({ windDirDeg: 355 }, cw.presets.pond);
  const b = cw.resolvePreset({ windDirDeg: 5 }, cw.presets.sea);
  const blend = cw.blendPreset(a, b, 0.5);
  assert.equal(blend.windDirDeg, 360);
  assert.equal(blend.shore.reach, 8.5);
  assert.equal(blend.shore.run, 0.925);
  assert.notEqual(blend.deep, a.deep);
  assert.notEqual(blend.deep, b.deep);
  assert.throws(() => cw.resolvePreset({ shore: { period: 0 } }), /shore/);
  assert.throws(() => cw.quality({ mirror: -1 }), /quality/);
});

test("CozyWater host detects strongest visible sun, hemisphere, ambient, background and fog", async () => {
  const { sceneLighting } = await import("cozywater/debug");
  const T = ThreeWater;
  const scene = new T.Scene();
  const sun = new T.DirectionalLight(0xff0000, 2);
  const dim = new T.DirectionalLight(0xffffff, 0.35);
  const group = new T.Group();
  group.position.set(1, 0, 0);
  group.add(sun);
  const hidden = new T.DirectionalLight(0xffffff, 10);
  hidden.visible = false;
  scene.background = new T.Color(0x4488ff);
  scene.fog = new T.FogExp2(0x808080, 0.002);
  scene.add(
    group,
    dim,
    hidden,
    new T.HemisphereLight(0x0000ff, 0x00ff00, Math.PI),
    new T.AmbientLight(0xffffff, Math.PI),
  );
  const light = sceneLighting(scene);
  assert.ok(light.sunDir.distanceTo(new T.Vector3(1, 1, 0).normalize()) < 1e-7);
  assert.deepEqual(light.sunColor.toArray(), [2, 0, 0]);
  assert.deepEqual(light.skyZenith.toArray(), [0, 0, 1]);
  assert.equal(light.bodyLight.g, 1.25);
  assert.equal(light.bodyLight.b, 1.75);
  assert.equal(light.fogDensity, 0.002);
  assert.ok(light.skyHorizon.equals(scene.fog.color));
  assert.equal(scene.background.getHex(), 0x4488ff);
});

test("CozyWater public constructor shares swash controls with transformed terrain and restores its hooks", async () => {
  const host = waterHost({
    level: 3,
    shore: {
      source: { heightmap: (x) => 3 - x },
      flow: () => [0, -1.5],
      waveBands: { period: 4, reach: 5 },
      swash: false,
      foam: false,
      ramp: { shelf: 2 },
    },
  });
  const w = new cw.Water(host);
  await w.ready;
  assert.equal(w.mesh.parent, host.scene);
  assert.equal(w.heightAt(2, 0), 3);
  assert.equal(w.depthAt(-2, 0), 0);
  assert.ok(Math.abs(w.sample(2, 0).flowZ + 1.5) < 0.02);
  assert.equal(w.look.shore.period, 4);
  assert.equal(w.look.shore.reach, 5);
  assert.equal(w.look.shore.run, 0);
  assert.equal(w.look.shoreFoam, 0);
  assert.equal(w.look.shore.rings, 0);
  assert.equal(w.look.shore.shelf, 2);
  const mat = new ThreeWater.MeshLambertMaterial();
  let calls = 0;
  const previous = (mat.onBeforeCompile = () => {
    calls++;
  });
  const key = mat.customProgramCacheKey;
  w.applySwash(mat);
  w.applySwash(mat);
  const shader = {
    vertexShader: ThreeWater.ShaderLib.lambert.vertexShader,
    fragmentShader: ThreeWater.ShaderLib.lambert.fragmentShader,
    uniforms: {},
  };
  mat.onBeforeCompile(shader);
  assert.equal(calls, 1);
  assert.match(shader.vertexShader, /modelMatrix\*vec4\(transformed/);
  assert.equal(shader.uniforms.cwWave, w.mesh.material.uniforms.cwWave);
  assert.equal(shader.uniforms.tShore, w.terrainSwashChunk().uniforms.tShore);
  w.dispose();
  assert.equal(mat.onBeforeCompile, previous);
  assert.equal(mat.customProgramCacheKey, key);
  assert.equal(host.scene.children.length, 0);
  mat.dispose();
});

test("CozyWater tier switch atomically replaces maps, preserves priorities and handles and respects fixed SDF inputs", async () => {
  const w = new cw.Water(waterHost());
  await w.ready;
  const raised = {
    id: "raised",
    priority: 4,
    level: 3,
    depthAt: (x) => (x < 0 ? 2 : 0),
    flowAt: () => [1, 0],
    flowSpeed: () => 1,
    swellAmp: () => 0,
  };
  const a = w.addBody(raised);
  const b = w.addBody({ ...raised, id: "under", priority: 1, level: 1, depthAt: () => 2 });
  assert.throws(() => w.addBody({ ...raised, id: "same" }), /priority/);
  assert.equal(w.mesh.children.length, 2);
  assert.equal(w.heightAt(-3, 0), 3);
  assert.equal(w.heightAt(3, 0), 1);
  assert.equal(w.heightAt(9, 0), 0);
  assert.match(w.mesh.material.fragmentShader, /cwAbove/);
  let released = 0;
  w.mesh.material.uniforms.tShore.value.addEventListener("dispose", () => released++);
  await w.setQuality("high");
  assert.equal(released, 1);
  assert.equal(w.heightAt(-3, 0), 3);
  assert.equal(w.debugState().shoreWidth, 24);
  assert.equal(w.reflection.target.width, 1280);
  await w.setQuality("low");
  assert.equal(w.debugState().shoreWidth, 12);
  assert.equal(w.mesh.material.detail, "low");
  a.remove();
  a.remove();
  assert.equal(w.heightAt(-3, 0), 1);
  b.remove();
  assert.equal(w.heightAt(-3, 0), 0);
  assert.doesNotMatch(w.mesh.material.fragmentShader, /cwAbove/);
  w.dispose();
  const fixed = new cw.Water(
    waterHost({ shore: { source: { heightmap: () => -1, resolution: 0.5 } } }),
  );
  await fixed.ready;
  await fixed.setQuality("low");
  assert.equal(fixed.debugState().shoreWidth, 24);
  fixed.dispose();
});

test("CozyWater ignores stale tier workers even if the user goes back before completion", async () => {
  const jobs = [];
  const worker = () => ({
    postMessage(job) {
      jobs.push(() => this.onmessage({ data: distanceJob(job) }));
    },
    terminate() {},
  });
  const w = new cw.Water(waterHost({ shore: { worker } }));
  jobs.shift()();
  await w.ready;
  const high = w.setQuality("high");
  await Promise.resolve();
  await w.setQuality("medium");
  jobs.shift()();
  await high;
  assert.equal(w.debugState().shoreWidth, 12);
  assert.equal(w.reflection.target.width, 640);
  w.dispose();
});

test("CozyWater keeps supplied footprint textures alive and applies a smaller wake cap", () => {
  const texture = new ThreeWater.Texture();
  let freed = 0;
  texture.addEventListener("dispose", () => freed++);
  const sources = new cw.WakeSources(64, 32, 1);
  const hull = sources.addWakeSource({
    id: "hull",
    pose: () => ({ x: 0, z: 0 }),
    footprint: texture,
    span: 2,
  });
  sources.addWakeSource({ id: "other", pose: () => ({ x: 1, z: 0 }) });
  sources.update(0, 0, 0, () => ({ x: 0, z: 0 }));
  assert.deepEqual(
    sources.field.drawn.map((x) => x.id),
    ["hull"],
  );
  hull.remove();
  sources.dispose();
  assert.equal(freed, 0);
  texture.dispose();
  assert.equal(freed, 1);
});

test("CozyWater quad buoyancy recovers after crossing dry land", async () => {
  const w = new cw.Water(
    waterHost({ level: 2, shore: { source: { heightmap: (x) => (x < 0 ? 5 : -2) } } }),
  );
  await w.ready;
  const f = new cw.Floater(w, { points: "quad", radius: 1, tilt: 1, ease: 1 });
  for (const x of [3, -3, 0.2, 4]) {
    f.update(new ThreeWater.Vector3(x, 0, 0), 0);
    assert.equal(f.y, 2);
    assert.ok([f.pitch, f.roll].every(Number.isFinite));
  }
  w.dispose();
});

test("CozyWater river direction is live, map currents take precedence and the shader chunks are callable", async () => {
  const w = new cw.Water(waterHost({ preset: "river" }));
  await w.ready;
  assert.equal(w.sample(0, 0).flowZ, -1);
  w.look.flowDirDeg = 0;
  assert.equal(w.velocityAt(0, 0).x, 1);
  const chunks = w.terrainSwashChunk();
  assert.match(chunks.vertex, /void cwSwashVertex/);
  assert.match(chunks.fragment, /void cwSwashFragment/);
  assert.doesNotMatch(chunks.fragment + chunks.vertex, /#include/);
  w.dispose();
  const host = waterHost({ preset: "river", shore: { flow: () => [0, -1] } });
  const m = new cw.Water(host);
  await m.ready;
  m.look.flowDirDeg = 0;
  assert.ok(Math.abs(m.velocityAt(1, 1).y + 1) < 0.02);
  m.dispose();
});

test("CozyWater textured wakes follow the hull through camera cuts and honour a parent transform", async () => {
  const { SceneSources } = await import("cozywater/debug");
  const T = ThreeWater;
  const s = new SceneSources(64);
  const texture = new T.Texture();
  let calls = 0;
  const pose = () => ({ x: ++calls, z: 3 });
  const a = s.addWakeSource({ pose, footprint: texture, span: 4 });
  const step = (i) => {
    const f = s.focus(new T.Vector3(i * 50, 0, 0));
    s.update(f.x, f.z, i * 0.1, () => ({ x: 0, z: 0 }));
    return f;
  };
  for (let i = 0; i < 5; i++) assert.equal(step(i).x, i + 1);
  assert.equal(calls, 5);
  assert.ok(s.field.trailCount > 1);
  a.remove();
  const parent = new T.Group();
  parent.rotation.y = Math.PI / 2;
  const object = new T.Object3D();
  object.position.z = 4;
  parent.add(object);
  const b = s.addWakeSource({ object, footprint: texture, span: 4 });
  a.remove();
  assert.ok(Math.abs(step(6).x - 4) < 1e-5);
  assert.ok(Math.abs(s.field.pose.y - 1) < 1e-5);
  b.remove();
  assert.equal(step(7).x, 350);
  texture.dispose();
  s.dispose();
});

test("wind controls stay continuous through every threshold", () => {
  for (let i = 0; i <= 1000; i++) {
    const calm = i / 1000;
    const a = cw.deriveCalm(calm - 1e-7),
      b = cw.deriveCalm(calm + 1e-7);
    for (const key of Object.keys(a)) assert(Math.abs(a[key] - b[key]) < 0.001, key);
  }
  assert.equal(cw.deriveCalm(1).swell, 0);
  assert.equal(cw.deriveCalm(0).swell, 1);
});

test("swell height vanishes at zero amplitude and reaches the crest at a quarter turn", () => {
  assert.equal(cw.swellHeight(0, 0, 0, 0), 0);
  const wave = { length: 20, dirDeg: 0, phase: Math.PI / 2, amp: 0.2 };
  assert(Math.abs(cw.swellHeight(0, 0, 0, 1, [wave]) - 0.2) < 1e-8);
});

test("wake slots prefer reserved sources, break ties consistently and evict distant wakes", async () => {
  const { rankWakeSources } = await import("../src/webgl2/wakeField.ts");
  const sources = ["b", "a", "far", "priority"].map((id, i) => ({
    id,
    x: [1, -1, 100, 15][i],
    z: 0,
    strength: 1,
    speed: 0,
    halfLength: 1,
    halfWidth: 1,
    reserved: i === 3,
  }));
  for (const list of [sources, [...sources].reverse()]) {
    const rank = rankWakeSources(list, 0, 0, 32, 2);
    assert.equal(rank.culled, 1);
    assert.equal(rank.dropped, 1);
    assert.deepEqual(
      rank.kept.map((s) => s.id),
      ["priority", "a"],
    );
  }
});

test("GUI controls stay live across preset changes", async () => {
  const { addWaterGui } = await import("cozywater/debug");
  const bindings = {};
  const folder = {
    add(object, key) {
      bindings[key] = object;
    },
  };
  const water = { look: cw.resolvePreset("lake") };
  assert.equal(addWaterGui({ addFolder: () => folder }, water), folder);
  water.look.shore = cw.resolvePreset("pond").shore;
  bindings.variation.variation = 0.3;
  assert.equal(water.look.shore.variation, 0.3);
});

test("WebGPU shore hook composes once, respects disabled swash and restores host materials", async () => {
  const { MeshStandardNodeMaterial } = await import("three/webgpu");
  const { terrainFilm } = await import("../src/tsl/swash.ts");
  // The graph is lazy. No renderer is needed to check the material lifecycle.
  const bank = new MeshStandardNodeMaterial();
  const setup = bank.setupOutput;
  const cache = bank.customProgramCacheKey;
  const disabled = terrainFilm({ host: { shore: { swash: false } } }, {});
  disabled.apply(bank);
  assert.equal(bank.setupOutput, setup);
  const active = terrainFilm({ host: {} }, {});
  active.apply(bank);
  const patched = bank.setupOutput;
  assert.notEqual(patched, setup);
  assert.match(bank.customProgramCacheKey(), /cozywater-shore/);
  active.apply(bank);
  assert.equal(bank.setupOutput, patched);
  assert.ok("cozywaterShoreCycle" in bank);
  active.dispose();
  assert.equal(bank.setupOutput, setup);
  assert.equal(bank.customProgramCacheKey, cache);
  assert.ok(!("cozywaterShoreCycle" in bank));
  bank.dispose();
});

test("Both renderers share the same samples, preset transitions, shore bakes and buoyancy", async () => {
  const gpu = await import("cozywater/webgpu");
  assert.equal(cw.Floater, gpu.Floater);
  const options = {
    preset: "river",
    shore: { source: { heightmap: (x, z) => x + 0.2 * z }, flow: (x, z) => [x / 8, z / 8] },
  };
  // Only the painted bed needs a browser. No pixels are read by these CPU assertions.
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return new Proxy(
          { createRadialGradient: () => ({ addColorStop() {} }) },
          {
            get: (target, key) => target[key] ?? (() => {}),
          },
        );
      }
    },
  );
  const pair = [];
  try {
    pair.push(new cw.Water(waterHost(options)));
    pair.push(new gpu.Water(waterHost(options)));
    await Promise.all(pair.map((w) => w.ready));
    for (const w of pair) w.setPreset({ swell: 0.8, swellDepth: 2, flowSpeed: 1.4 }, { blend: 1 });
    for (const tier of ["medium", "high", "low"]) {
      await Promise.all(pair.map((w) => w.setQuality(tier)));
      for (const dt of [0, 0.1, 0.25]) {
        for (const w of pair) w.update(dt);
        const sample = (w) =>
          [-4, -1, 1].map((x) => [
            w.sample(x, 1),
            w.normalAt(x, 1),
            w.velocityAt(x, 1),
            w.shoreDistanceAt(x, 1),
          ]);
        assert.deepEqual(sample(pair[0]), sample(pair[1]));
        assert.deepEqual(pair[0].debugState(), pair[1].debugState());
      }
    }
  } finally {
    vi.unstubAllGlobals();
    for (const w of pair) {
      w.dispose();
      assert.equal(w.mesh.parent, null);
      assert.throws(() => w.update(0), /disposed/);
    }
  }
});

test("optional shallow optics survive tier changes and stay off by default", async () => {
  for (const caustics of [undefined, "tile", "jacobian"]) {
    const optics = caustics && { bentRay: true, caustics, fineGlitter: true, spectral: true };
    const water = new cw.Water({ ...waterHost(), optics });
    await water.ready;
    for (const quality of ["low", "medium", "ultra"]) {
      await water.setQuality(quality);
      const d = water.mesh.material.defines;
      for (const key of ["CW_BENT", "CW_FINE", "CW_SPECTRAL"])
        assert.equal(Boolean(d[key]), Boolean(optics));
      assert.equal(Boolean(d.CW_TILE), caustics === "tile");
      assert.equal(Boolean(d.CW_FOCUS), caustics === "jacobian");
    }
    water.dispose();
  }
});

test("shore foam breaks into soft rounded patches instead of thin cell walls", async () => {
  const { makeFoamTexture } = await import("../src/webgl2/textures.ts");
  const tex = makeFoamTexture();
  const { width, height, data } = tex.image;
  // A bright bubble centre has a soft skirt in every direction. A bright
  // point on a cell wall has dark neighbours across the wall.
  const sample = (x, y) => data[4 * (((y + height) % height) * width + ((x + width) % width))];
  let bright = 0;
  let surrounded = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (sample(x, y) < 200) continue;
      bright++;
      if (Math.min(sample(x - 1, y), sample(x + 1, y), sample(x, y - 1), sample(x, y + 1)) > 100)
        surrounded++;
    }
  }
  tex.dispose();
  assert.ok(bright > width * height * 0.03 && bright < width * height * 0.3);
  assert.ok(surrounded > bright * 0.9, "too many thin ridges");
});
