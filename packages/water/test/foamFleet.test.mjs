import assert from "node:assert/strict";
import { Texture } from "three";
import { test } from "vitest";
import { FOAM_CORNERS } from "../src/core/foamTrail.ts";
import { covered, FADE, harbour, inside, STEP, share, slots } from "./harbour.mjs";

test("four boats can have a foam trail, and a fifth throws and leaves nothing behind", () => {
  const { water, field, add, run } = harbour();
  const list = ["a", "b", "c", "d"].map((id, i) => add(id, 0, 6 * i));
  for (const more of [{}, { footprint: new Texture(), span: 4 }])
    assert.throws(() => add("e", 0, 30, more), /At most 4 wake sources can have a foam trail/);
  add("e", 0, 30, { foamTrail: false });
  run(3);
  assert.deepEqual(inside(field), ["a", "b", "c", "d"]);
  assert.equal(field.foam.size, 4);
  assert.equal(slots(field).length, 5);
  list[1].handle.remove();
  water.addWakeSource({ id: "f", foamTrail: true, pose: () => ({ x: 0, z: 0 }) });
  assert.equal(field.foam.size, 4);
});

test("boats share the map while the window round them stays small", () => {
  for (const [name, gap, both, size] of [
    ["side by side", [0, 20], true, 32],
    ["side by side", [0, 40], true, 48],
    ["side by side", [0, 60], false, 24],
    ["in line", [20, 0], true, 40],
    ["in line", [38, 0], true, 56],
    ["in line", [60, 0], false, 24],
  ]) {
    const { field, eye, add, run } = harbour();
    add("a", -20, 0);
    add("b", -20 - gap[0], gap[1]);
    run(3, () => {
      eye.x += 6 * STEP;
      covered(field);
    });
    assert.deepEqual(inside(field), both ? ["a", "b"] : ["a"], `${name} ${gap}`);
    assert.equal(covered(field), size, `${name} ${gap}`);
  }
});

test("crossing boats stay whole in the map from start to end", () => {
  const { field, add, run } = harbour();
  add("a", -24, 0);
  const b = add("b", 0, -24);
  [b.vx, b.vz] = [0, 6];
  run(8, () => covered(field));
  assert.deepEqual(inside(field), ["a", "b"]);
});

test("boats that move apart fade out whole and come back softly", () => {
  // A fast one runs away from the other. Its trail alone is up to 48 m long.
  const { field, eye, add, run } = harbour();
  add("near", 0, 0);
  const far = add("far", 0, 10, {}, 20);
  let [last, widest, drop, rise] = [1, 0, 0, 0];
  const watch = () => {
    eye.x += 6 * STEP;
    widest = Math.max(widest, covered(field));
    const now = share(field, "far") ?? 0;
    drop = Math.max(drop, last - now);
    rise = Math.max(rise, now - last);
    last = now;
  };
  run(1, watch);
  assert.deepEqual(inside(field), ["far", "near"]);
  run(5, watch);
  assert.deepEqual(inside(field), ["near"]);
  assert.equal(last, 0);
  assert(widest >= 64, "Expected the window to follow the boat as it fades");
  assert(Math.abs(drop - FADE) < 1e-9, `Expected an even fade, got ${drop}`);
  far.vx = -8;
  run(6, watch);
  assert.deepEqual(inside(field), ["far", "near"]);
  assert.equal(last, 1);
  assert(Math.abs(rise - FADE) < 1e-9, `Expected an even fade, got ${rise}`);
});

test("a boat in the map stays up to 64 m, and another joins only within 56 m", () => {
  const { field, eye, add, run } = harbour();
  add("a", 0, 0);
  const b = add("b", 0, 40);
  const ends = [];
  const until = (vz, there) => {
    b.vz = vz;
    for (let i = 0; i < 3000 && inside(field).includes("b") !== there; i++) {
      eye.x += 6 * STEP;
      run(STEP);
      ends.push(field.foam.frame[2]);
    }
    b.vz = 0;
    return ends.at(-1);
  };
  run(2);
  assert.equal(inside(field).length, 2);
  until(2, false);
  const out = b.z;
  assert(out > 56 && out < 63, `Left at ${out}`);
  until(-2, true);
  assert(b.z < out - 5, `Joined at ${b.z}, left at ${out}`);
});

test("two boats at like distances do not take turns", () => {
  const { field, eye, add, run } = harbour();
  add("a", 0, -45);
  add("b", 0, 45);
  eye.z = -1;
  run(2, () => (eye.x += 6 * STEP));
  assert.deepEqual(inside(field), ["a"]);
  run(4, (i) => {
    eye.x += 6 * STEP;
    eye.z = i % 2 ? 4 : -4;
    assert.deepEqual(inside(field), ["a"]);
  });
  eye.z = 8;
  run(1, () => (eye.x += 6 * STEP));
  assert.deepEqual(inside(field), ["b"]);
});

test("one long trail is never left out, and makes room for others inside it", () => {
  const { field, eye, add, run } = harbour();
  add("long", 0, 0, { foamTrail: { lifetime: 8 } }, 20);
  run(5, () => (eye.x += 20 * STEP));
  const alone = covered(field);
  assert(alone > 64, `Expected a long trail, got ${alone}`);
  add("near", eye.x - 12, 20, {}, 20);
  run(1.5, () => (eye.x += 20 * STEP));
  assert.deepEqual(inside(field), ["long", "near"]);
  assert.equal(covered(field), alone);
});

test("a farther boat still gets a place when a nearer one does not fit", () => {
  const { field, add, run } = harbour();
  add("a", 0, 0, {}, 2);
  const wide = add("wide", 0, 25, { foamTrail: { lifetime: 8 } }, 0);
  wide.vz = 10;
  add("c", 6, -30, {}, 2);
  run(3);
  // "wide" is nearer or as near for a while, but its trail runs away from the others.
  run(2);
  assert(inside(field).includes("a") && inside(field).includes("c"));
  assert(!inside(field).includes("wide"));
});

test("adding a source does not end a fade of the map", () => {
  const { water, field, eye, add, run } = harbour();
  add("a", 0, 0);
  const b = add("b", 0, 40);
  const follow = () => (eye.x += 6 * STEP);
  run(2, follow);
  b.vz = 6;
  while (share(field, "b") === 1) run(STEP, follow);
  const now = share(field, "b");
  assert(now < 1 && now > 0.8);
  water.addWakeSource({ id: "x", pose: () => ({ x: eye.x, z: 3 }) });
  run(STEP);
  assert.equal(share(field, "b"), now, "No time passes in this step");
  run(2 * STEP);
  assert(share(field, "b") < now);
});

test("a boat drifts with the current where it is", () => {
  const { field, add, run } = harbour({ flow: (_, z) => ({ x: 0, z: z > 5 ? 1 : 0 }) });
  add("a", 0, 0);
  add("b", 0, 10);
  run(1.5);
  const tail = (id) => {
    const { place, rows } = field.foam.shown.find((s) => s.id === id).ribbons;
    const at = 4 * FOAM_CORNERS * (rows - 1);
    return (place[at + 1] + place[at + 4 * 3 + 1]) / 2;
  };
  assert(Math.abs(tail("a")) < 0.3, `The first one lies in still water, got ${tail("a")}`);
  assert(tail("b") > 11, `The other one's foam is carried along, got ${tail("b")}`);
});

test("the map is larger only while two or more boats are registered", () => {
  const { field, add } = harbour();
  assert.equal(field.foam, undefined);
  const a = add("a", 0, 0);
  const { foam } = field;
  assert.equal(foam.texels, 1024);
  const b = add("b", 500, 0);
  assert.equal(foam.texels, 2048, "Out of sight counts too");
  assert.equal(field.foam, foam, "Expected no new shader");
  b.handle.remove();
  assert.equal(foam.texels, 1024);
  a.handle.remove();
  assert.equal(field.foam, undefined);
});
