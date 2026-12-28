import assert from "node:assert/strict";
import { Texture } from "three";
import { test } from "vitest";
import { FOAM_CORNERS, FOAM_ROWS } from "../src/core/foamTrail.ts";
import { SourceTracker } from "../src/core/sources.ts";
import { WakeState } from "../src/core/wakeState.ts";

const STEP = 1 / 60;
const still = () => ({ x: 0, z: 0 });
const tracker = () => new SourceTracker((fallback) => new WakeState(fallback));

/** A boat driven by speed(t) and bend(t) in radians per metre. */
function boat(foamTrail = true, more = {}) {
  const at = { x: 0, z: 0, heading: 0, speed: 0, t: 0 };
  const water = tracker();
  const config = {
    id: "boat",
    footprint: "box",
    radius: 0.72,
    halfLength: 1.9,
    foamTrail,
    pose: () => ({
      x: at.x,
      z: at.z,
      yaw: Math.atan2(Math.cos(at.heading), Math.sin(at.heading)),
      vx: at.speed * Math.cos(at.heading),
      vz: at.speed * Math.sin(at.heading),
    }),
    ...more,
  };
  const handle = water.addWakeSource(config);
  const sail = (seconds, speed, bend = 0, each = () => {}) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      at.speed = typeof speed === "function" ? speed(i * STEP) : speed;
      at.heading += bend * at.speed * STEP;
      at.x += Math.cos(at.heading) * at.speed * STEP;
      at.z += Math.sin(at.heading) * at.speed * STEP;
      at.t += STEP;
      water.update(at.x, at.z, at.t, still);
      each(rows(water));
    }
    return rows(water);
  };
  return { water, handle, config, sail, at };
}
/** Rows newest first: the two ribbons' middles, the most foam in the row and its age (0..1). */
function rows({ field: { foam } }) {
  return Array.from({ length: foam?.rows ?? 0 }, (_, row) => {
    const corner = (c) => 4 * (row * FOAM_CORNERS + c);
    const middle = (c) =>
      [0, 1].map((k) => (foam.place[corner(c) + k] + foam.place[corner(c + 1) + k]) / 2);
    const force = [0, 1, 2, 3, 4, 5].map((c) => foam.look[corner(c)]);
    return {
      sides: [middle(0), middle(2)],
      foam: Math.max(...force),
      age: foam.look[corner(0) + 1],
    };
  });
}
const most = (list) => Math.max(0, ...list.map((r) => r.foam));

test("a foam trail is off by default and goes away with its source", () => {
  assert.equal(boat(true, { foamTrail: undefined }).water.field.foam, undefined);
  assert.equal(boat(false).water.field.foam, undefined);
  const { water, handle } = boat();
  assert(water.field.foam);
  handle.remove();
  assert.equal(water.field.foam, undefined);
});

test("foam starts above the start speed and grows to its full strength", () => {
  assert.equal(most(boat().sail(6, 1.8)), 0);
  const some = most(boat().sail(6, 3));
  assert(some > 0.2 && some < 0.7, `Expected some foam, got ${some}`);
  assert(most(boat().sail(6, 4.4)) > 0.99);
  assert.equal(most(boat({ startSpeed: 5, fullSpeed: 9 }).sail(6, 5)), 0);
  assert(most(boat({ startSpeed: 0.3, fullSpeed: 1 }).sail(6, 1)) > 0.99);
});

test("strength scales the foam with the strength of the source", () => {
  assert(Math.abs(most(boat({ strength: 0.5 }).sail(6, 6)) - 0.5) < 0.01);
  assert(Math.abs(most(boat({ strength: 0.5 }, { strength: 0.5 }).sail(6, 6)) - 0.25) < 0.01);
  assert.equal(most(boat({ strength: 0 }).sail(6, 6)), 0);
});

test("the lifetime sets how long the trail is", () => {
  for (const [options, seconds] of [
    [true, 2.25],
    [{ lifetime: 1 }, 1],
    [{ lifetime: 5 }, 5],
  ]) {
    const list = boat(options).sail(8, 6);
    const [a, b] = [list[0], list.at(-1)].map((r) => (r.sides[0][0] + r.sides[1][0]) / 2);
    assert(Math.abs(a - b - 6 * seconds) < 0.5, `Expected ${6 * seconds} m, got ${a - b}`);
    assert(list.every((r) => r.age <= 1));
  }
});

test("foam thins out as the boat stops, and none is left a lifetime later", () => {
  const { sail } = boat();
  sail(4, 6);
  let before = 1;
  sail(
    3,
    (t) => Math.max(0, 6 - 3 * t),
    0,
    (list) => {
      const now = list[0]?.foam ?? 0;
      assert(Math.abs(now - before) < 0.1, "Expected no sudden change at the boat");
      before = now;
    },
  );
  assert.equal(most(sail(2.5, 0)), 0);
});

test("ribbons stay whole in tight turns and through a figure eight", () => {
  for (const radius of [2, 3, 5]) {
    const { sail } = boat();
    sail(3, 6);
    const loop = (2 * Math.PI * radius) / 6;
    for (const side of [1, -1])
      sail(loop, 6, side / radius, (list) => {
        for (let i = 1; i < list.length; i++)
          for (const k of [0, 1]) {
            const [a, b] = [list[i - 1].sides[k], list[i].sides[k]];
            assert(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1, "Expected short pieces");
          }
      });
  }
});

test("fast boats keep their whole trail, with a box or a texture for a hull", () => {
  for (const speed of [6, 13, 20, 39])
    for (const more of [{}, { footprint: new Texture(), span: 4 }]) {
      const list = boat(true, more).sail(6, speed);
      const [a, b] = [list[0], list.at(-1)].map((r) => (r.sides[0][0] + r.sides[1][0]) / 2);
      assert(a - b > Math.min(2.25 * speed, 50) - 1, `${speed} m/s left ${a - b} m`);
      assert(most(list) > 0.99 && list.length < FOAM_ROWS);
    }
});

test("a lifetime longer than the recorded path ends softly", () => {
  const { sail } = boat({ lifetime: 8 });
  sail(10, 10, 0, (list) => {
    assert(list.length < FOAM_ROWS);
    if (list.length && list.at(-1).age < 0.98) assert(list.at(-1).foam < 0.05);
  });
  sail(12, 10, 1 / 2, (list) => {
    assert(list.length < FOAM_ROWS);
    if (list.length && list.at(-1).age < 0.98) assert(list.at(-1).foam < 0.05);
  });
});

test("a second foam trail and settings that make no sense throw", () => {
  const { water, handle, config } = boat();
  const other = { ...config, id: "other" };
  assert.throws(() => water.addWakeSource(other), /One wake source with a foam trail/);
  water.addWakeSource({ ...other, foamTrail: false }).remove();
  handle.remove();
  water.addWakeSource(other).remove();
  for (const foamTrail of [
    { strength: 1.5 },
    { strength: -1 },
    { startSpeed: -1 },
    { startSpeed: 5 },
    { startSpeed: 3, fullSpeed: 3 },
    { fullSpeed: Number.NaN },
    { fullSpeed: Number.POSITIVE_INFINITY },
    { lifetime: 0 },
    { lifetime: 60 },
  ])
    assert.throws(() => water.addWakeSource({ ...other, foamTrail }), /Foam trail/);
  // Nothing of a refused source stays behind.
  water.addWakeSource(other);
});

test("replacing a source under its own id keeps the trail and its shader", () => {
  const { water, handle, config, sail, at } = boat();
  const before = sail(4, 6);
  const ribbons = water.field.foam;
  handle.remove();
  water.addWakeSource({ ...config, foamTrail: { strength: 0.5 } });
  water.update(at.x, at.z, at.t + STEP, still);
  assert.equal(water.field.foam, ribbons);
  assert(Math.abs(rows(water).length - before.length) <= 2);
  assert(Math.abs(most(rows(water)) - 0.5) < 0.01);
});
