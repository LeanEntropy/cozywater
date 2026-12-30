import assert from "node:assert/strict";
import { Texture } from "three";
import { test } from "vitest";
import { FADE, harbour, inside, STEP, slots, straight } from "./harbour.mjs";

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
