import assert from "node:assert/strict";
import { Texture } from "three";
import { test } from "vitest";
import { FoamSheet } from "../src/core/foamGeometry.ts";
import { FOAM_CORNERS } from "../src/core/foamTrail.ts";
import { SourceTracker } from "../src/core/sources.ts";
import { WakeState } from "../src/core/wakeState.ts";

const STEP = 1 / 60;
const FADE = STEP / 0.25;
const still = () => ({ x: 0, z: 0 });

/** Boats that run straight along +x unless told otherwise. */
function harbour({ maxSources = 8, flow = still } = {}) {
  const water = new SourceTracker((fallback) => new WakeState(fallback, 64, maxSources));
  const { field } = water;
  const boats = [];
  const eye = { x: 0, z: 0, t: 0 };
  function add(id, x, z, more = {}, speed = 6) {
    const at = { x, z, vx: speed, vz: 0, hidden: false };
    const pose = () => (at.hidden ? undefined : { ...at, yaw: Math.atan2(at.vx, at.vz) });
    const config = { id, footprint: "box", radius: 0.72, halfLength: 1.9, foamTrail: true, pose };
    at.handle = water.addWakeSource({ ...config, ...more });
    boats.push(at);
    return at;
  }
  function run(seconds, each = () => {}) {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      for (const b of boats) {
        b.x += b.vx * STEP;
        b.z += b.vz * STEP;
      }
      eye.t += STEP;
      water.update(eye.x, eye.z, eye.t, flow);
      each(i);
    }
  }
  return { water, field, eye, add, run };
}
const inside = (field) =>
  field.foam.shown.flatMap((b) => (b.inside && b.ribbons.rows > 1 ? [b.id] : [])).sort();
const slots = (field) => field.drawn.map((d) => d.id).sort();
const share = (field, id) => field.foam.shown.find((b) => b.id === id)?.ribbons.share;
/** Share of the straight wave each source shows. */
const straight = (field) =>
  Object.fromEntries(field.drawn.map(({ id }, i) => [id, field.inputs.shape.value[i].w]));
/** The window that the renderers use, with every vertex of the drawn trails inside. */
function covered(field) {
  const sheet = new FoamSheet(field.foam);
  if (!sheet.refresh()) return 0;
  const [x, z, size] = sheet.window.toArray();
  for (const { ribbons } of field.foam.shown) {
    if (!ribbons.share || ribbons.rows < 2) continue;
    for (let i = 0; i < ribbons.rows * FOAM_CORNERS; i++) {
      const [px, pz] = ribbons.place.subarray(4 * i);
      assert(Math.max(Math.abs(px - x), Math.abs(pz - z)) < size / 2, "Expected the whole trail");
    }
  }
  return size;
}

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

test("the main boat is the first with reserved, else the first one, and the camera cannot change it", () => {
  for (const [reserved, main] of [
    [[], "a"],
    [["c"], "c"],
    [["b", "c"], "b"],
  ]) {
    const { field, eye, add, run } = harbour();
    ["a", "b", "c"].forEach((id, i) => {
      add(id, 0, 8 * i, { reserved: reserved.includes(id) });
    });
    run(1);
    assert.equal(field.foam.main, main);
    for (const z of [-20, 40, 8]) {
      eye.z = z;
      run(0.3);
      assert.equal(field.foam.main, main);
      assert.equal(field.foam.lead, 1);
      const expected = { a: 1, b: 1, c: 1, [main]: 0 };
      assert.deepEqual(straight(field), expected);
    }
  }
});

test("the bending wave passes on when the main boat is hidden, removed or out of range", () => {
  for (const [name, leave, back] of [
    ["hidden", (b) => (b.hidden = true), (b) => (b.hidden = false)],
    ["removed", (b) => b.handle.remove(), () => {}],
    ["out of range", (b) => (b.z = 900), (b) => (b.z = 16)],
  ]) {
    const { field, eye, add, run } = harbour();
    add("a", 0, 0);
    add("b", 0, 8);
    const c = add("c", 0, 16, { reserved: true });
    const follow = () => (eye.x += 6 * STEP);
    run(2, follow);
    assert.equal(field.foam.main, "c");
    leave(c);
    let lead;
    run(1, () => {
      follow();
      if (field.foam.main === "c") return;
      assert.equal(field.foam.main, "a", name);
      const { uTrailHull, uTrailN } = field.inputs;
      assert(uTrailN.value > 4, "Expected the path it has already travelled");
      const now = lead === undefined ? 0 : Math.min(1, lead + FADE);
      // The step that removes a source counts as one without time.
      assert(Math.abs(field.foam.lead - now) < 1e-9);
      lead = field.foam.lead;
      assert(Math.abs(uTrailHull.value.z - lead) < 1e-9);
      assert(Math.abs(straight(field).a - (1 - lead)) < 1e-9);
    });
    assert.equal(lead, 1);
    back(c);
    run(1, follow);
    assert.equal(field.foam.main, "a", "Expected the wave to stay");
  }
});

test("foam boats leave the reserved slots to others", () => {
  const raft = { foamTrail: false, footprint: "circle", reserved: true };
  for (const [maxSources, expected] of [
    [1, ["a"]],
    [2, ["a", "raft"]],
    [8, ["a", "b", "c", "d", "raft"]],
  ]) {
    const { field, add, run } = harbour({ maxSources });
    ["a", "b", "c", "d"].forEach((id, i) => {
      add(id, 0, 4 * i);
    });
    // Farther away than all boats.
    const far = add("raft", 0, 25, raft, 0.5);
    far.x = 5;
    run(1.5);
    assert.deepEqual(slots(field), expected, `${maxSources} slots`);
    // Only boats with a slot have foam, and only they keep a path.
    assert.deepEqual(
      inside(field),
      expected.filter((id) => id !== "raft"),
    );
    assert.equal(field.foam.main, "a");
  }
});

test("a textured hull works with and without foam beside other boats", () => {
  for (const foamTrail of [true, false]) {
    const { field, eye, add, run } = harbour();
    const hull = add("hull", 0, 0, { footprint: new Texture(), span: 5, foamTrail });
    add("b", 0, 6);
    add("c", 0, 12, { reserved: true });
    const follow = () => {
      eye.x = hull.x;
      eye.z = hull.z;
    };
    // The window follows the hull, as in SceneTracker.
    follow();
    run(3, follow);
    // Being a hull gives it a slot, but only reserved: true asks for the bending wave.
    assert.equal(field.foam.main, "c");
    assert.deepEqual(inside(field), foamTrail ? ["b", "c", "hull"] : ["b", "c"]);
  }
});

test("one boat that teleports or is replaced does not touch the others", () => {
  const { water, field, add, run } = harbour();
  add("a", 0, 0);
  const b = add("b", 0, 8);
  run(3);
  const rows = (id) => field.foam.shown.find((s) => s.id === id).ribbons.rows;
  const before = rows("a");
  const { ribbons } = field.foam.shown.find((s) => s.id === "b");
  b.x += 25;
  run(STEP);
  assert.equal(ribbons.rows, 0);
  assert(rows("a") >= before - 1);
  run(3);
  const length = rows("b");
  b.handle.remove();
  const pose = () => ({ ...b, yaw: Math.PI / 2 });
  water.addWakeSource({ id: "b", radius: 0.72, halfLength: 1.9, foamTrail: true, pose });
  run(STEP);
  assert(Math.abs(rows("b") - length) <= 2, "Expected the trail to go on");
  assert.equal(field.foam.shown.find((s) => s.id === "b").ribbons, ribbons);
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
