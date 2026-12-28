import assert from "node:assert/strict";
import { test } from "vitest";
import { MAX_TRAIL, TRAIL_LIFE_S, WakeState } from "../src/core/wakeState.ts";

const STEP = 1 / 60;
const boat = { id: "boat", reserved: true, strength: 1, halfLength: 2.7, halfWidth: 0.9 };

/** Drive a field along poses of [x, z, speed, direction]. */
function sail(poses, field = new WakeState(null), dt = STEP) {
  for (const [x, z, speed, angle] of poses)
    field.setSources(
      [{ ...boat, x, z, speed, dirX: Math.cos(angle), dirZ: Math.sin(angle) }],
      dt,
      x,
      z,
    );
  return field;
}
/** Uploaded points, newest first. */
function points(field) {
  const { uTrail, uTrailAxis, uTrailN } = field.inputs;
  return Array.from({ length: uTrailN.value }, (_, i) => {
    const [x, z, age, speed] = uTrail.value[i].toArray();
    const [ax, az, left, right] = uTrailAxis.value[i].toArray();
    const length = Math.hypot(ax, az);
    return { x, z, age, speed, tx: ax / length, tz: az / length, left, right, index: length - 1 };
  });
}
/** Straight run along +x with a speed that depends on time. */
function straight(velocity, seconds) {
  let x = 0;
  return Array.from({ length: Math.round(seconds * 60) }, (_, i) => {
    x += velocity(i * STEP) * STEP;
    return [x, 0, velocity(i * STEP), 0];
  });
}
const circle = (radius, speed, seconds) =>
  Array.from({ length: Math.round(seconds * 60) }, (_, i) => {
    const a = (i * speed * STEP) / radius;
    return [radius * Math.sin(a), -radius * Math.cos(a), speed, a];
  });
/** Forwards, a stop at 3 m/s2, then back over the same water. */
const reversal = (seconds) => {
  let x = 0;
  return Array.from({ length: Math.round(seconds * 60) }, (_, i) => {
    const v = Math.max(-4, 4 - 3 * Math.max(0, i * STEP - 2));
    x += v * STEP;
    return [x, 0, Math.abs(v), v < 0 ? Math.PI : 0];
  });
};
const finite = (list) =>
  assert(
    list.every((p) => Object.values(p).every(Number.isFinite)),
    "Expected finite points",
  );

/** The recording rule before bends were stored: distance alone, 20 points with the live one. */
function byDistance(poses) {
  let trail = [];
  poses.forEach(([x, z, speed], i) => {
    const t = (i + 1) * STEP;
    const moved = trail[0] ? Math.hypot(x - trail[0].x, z - trail[0].z) : Infinity;
    if (moved >= Math.max(1, Math.min(speed * 9, 54) / 17)) trail.unshift({ x, z, t, speed });
    trail = trail.slice(0, 19).filter((p) => t - p.t <= 9);
  });
  const [x, z, speed] = poses.at(-1);
  if (trail[0] && Math.hypot(trail[0].x - x, trail[0].z - z) < 0.05) trail.shift();
  return [{ x, z, t: poses.length * STEP, speed }, ...trail];
}

test("a straight wake keeps the points and sample indices it always had", () => {
  const runs = {
    slow: () => 1,
    cruise: () => 2,
    fast: () => 5.6,
    racing: () => 12,
    start: (t) => Math.min(5.6, 0.5 + t),
    brake: (t) => Math.max(0, 5.6 - 2 * Math.max(0, t - 4)),
    stop: (t) => (t < 4 ? 5.6 : 0),
  };
  for (const [name, velocity] of Object.entries(runs))
    for (const seconds of [0.1, 1, 5, 8, 12]) {
      const poses = straight(velocity, seconds);
      const expected = byDistance(poses),
        actual = points(sail(poses));
      assert.equal(actual.length, expected.length, `${name} after ${seconds} s`);
      actual.forEach((p, i) => {
        assert(Math.abs(p.x - expected[i].x) < 1e-9 && p.z === expected[i].z);
        assert.equal(p.speed, expected[i].speed);
        assert(Math.abs(p.age - (poses.length * STEP - expected[i].t)) < 1e-9);
        assert(Math.abs(p.index - i) < 1e-9, `${name} after ${seconds} s`);
        assert(p.left < 1e-12 && p.right > -1e-12 && Math.abs(p.tx + 1) < 1e-12);
      });
    }
});

test("turns store extra points within the limit and spacing", () => {
  for (const [radius, speed] of [
    [0.7, 6],
    [2, 5.6],
    [4, 2],
    [5, 5.6],
  ]) {
    const field = new WakeState(null);
    for (const pose of circle(radius, speed, 16)) {
      sail([pose], field);
      const list = points(field);
      assert(list.length <= MAX_TRAIL);
      finite(list);
      // The live point may be closer.
      for (let i = 2; i < list.length; i++) {
        const [a, b] = [list[i - 1], list[i]];
        assert(Math.hypot(a.x - b.x, a.z - b.z) >= 0.35 - 1e-9);
        assert(b.index > a.index && b.age > a.age);
        assert(Math.abs(a.tx * b.tx + a.tz * b.tz) > 0.2, "Expected small steps in direction");
      }
      assert(list.at(-1).age <= TRAIL_LIFE_S);
    }
    // Exact on a circle. The path runs backwards, so the sign is that of the opposite turn.
    if (radius >= 2)
      for (const p of points(field))
        assert(p.left === 0 && Math.abs(p.right * radius + 1) < 1e-9, "Expected 1 / radius");
  }
});

test("short trails are finite and an isolated segment is straight", () => {
  const field = new WakeState(null);
  assert.equal(field.trailCount, 0);
  sail([[0, 0, 5.6, 0]], field);
  assert.equal(field.trailCount, 1);
  finite(points(field));
  sail([[1, 0, 5.6, 0]], field);
  assert.equal(field.trailCount, 2);
  finite(points(field));
  assert(points(field).every((p) => p.left === 0 && p.right === 0));
  sail(
    [
      [3, 0, 5.6, 0],
      [4, 0, 5.6, 0],
    ],
    field,
  );
  assert.equal(field.trailCount, 3);
  finite(points(field));
});

test("a stopped hull keeps its heading and mooring jitter stores nothing", () => {
  const field = sail(circle(4, 5.6, 2));
  const moving = points(field)[0];
  const [x, z] = circle(4, 5.6, 2).at(-1);
  // A stopped box source reports (0, 1).
  sail([[x, z, 0, Math.PI / 2]], field);
  const stopped = points(field)[0];
  assert.deepEqual([stopped.tx, stopped.tz], [moving.tx, moving.tz]);
  const count = field.trailCount;
  for (let i = 0; i < 60; i++) sail([[x + 0.001 * (i % 2), z, 0.06, i * 2]], field);
  assert.equal(field.trailCount, count);
  // Faster noise reverses the heading every frame, on the spot.
  for (let i = 0; i < 60; i++) sail([[x + 0.01 * (i % 2), z, 0.6, (i % 2) * Math.PI]], field);
  assert(field.trailCount <= count + 3);
  finite(points(field));
});

test("an abrupt stop in a turn changes speed evenly back to the last anchor", () => {
  const field = sail(circle(4, 5.6, 2.6));
  const [x, z] = circle(4, 5.6, 2.6).at(-1);
  for (let i = 0; i < 30; i++) sail([[x, z, 0, 0]], field);
  const list = points(field);
  const anchor = list.findIndex((p, i) => i && Math.abs(p.index - 1) < 1e-9);
  assert(anchor > 1, "Expected a bend before the first anchor");
  for (const p of list.slice(0, anchor + 1)) {
    assert(Math.abs(p.speed - 5.6 * p.index) < 1e-9);
    assert(Math.abs(p.age - list[anchor].age * p.index) < 1e-9);
  }
});

test("packed planes agree with the points and unused ones never match", () => {
  const field = sail(circle(4, 5.6, 2.3));
  field.packPlanes();
  const { uPlanes, uTrail, uTrailAxis, uTrailN } = field.inputs;
  const at = (i, x, z) => {
    const [px, pz, offset] = [0, 1, 2].map((k) => {
      const row = uPlanes.value[3 * Math.floor(i / 4) + k];
      return row.getComponent(i % 4);
    });
    return px * x + pz * z + offset;
  };
  assert(uTrailN.value % 4, "Expected a partly filled block");
  for (let i = 0; i < MAX_TRAIL; i++) {
    const p = uTrail.value[i],
      axis = uTrailAxis.value[i];
    const expected = i < uTrailN.value ? (3 - p.x) * axis.x + (-7 - p.y) * axis.y : 1;
    assert(Math.abs(at(i, 3, -7) - expected) < 1e-9);
  }
});

test("a reversal ends one wake and starts another at the turning point", () => {
  const list = points(sail(reversal(5)));
  finite(list);
  const i = list.findIndex((p, k) => {
    const next = list[k + 1];
    return next && p.speed === 0 && next.speed === 0 && p.x === next.x;
  });
  assert(i > 0, "Expected the turning point twice");
  const [after, before] = [list[i], list[i + 1]];
  assert(Math.abs(after.x - (8 + 8 / 3)) < 0.1);
  assert(after.tx > 0.999 && before.tx < -0.999);
  assert(list.slice(0, i + 1).every((p) => p.tx > 0.999));
  assert(list.slice(i + 1).every((p) => p.tx < -0.999));
  assert(list.every((p) => p.left < 1e-6 && p.right > -1e-6));
});

test("a trail starts again after a teleport, an owner change and clearTrail", () => {
  const run = straight(() => 5.6, 3);
  const x = run.at(-1)[0];
  const field = sail(run);
  assert(field.trailCount > 3);
  const before = points(field);
  sail([run.at(-1)], field, 0);
  assert.deepEqual(points(field), before, "No time passes");
  field.advect(2, 1);
  sail([[x + 2, 1, 5.6, 0]], field, 0);
  points(field).forEach((p, i) => {
    assert(Math.abs(p.x - before[i].x - 2) < 1e-9 && Math.abs(p.z - 1) < 1e-9);
  });
  sail([[x + 100, 0, 5.6, 0]], field);
  assert.equal(field.trailCount, 1);
  sail(run, field);
  field.clearTrail();
  sail([run.at(-1)], field);
  assert.equal(field.trailCount, 1);
  sail(run, field);
  const other = { ...boat, id: "other", x, z: 0, speed: 1, dirX: 1, dirZ: 0 };
  field.setSources([other], STEP, x, 0);
  // The first boat fades out before the other one owns the only trail.
  for (let i = 0; i < 20; i++) field.setSources([other], STEP, x, 0);
  assert.equal(field.trailCount, 1);
  field.setSources([]);
  assert.equal(field.trailCount, 0);
});
