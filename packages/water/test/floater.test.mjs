import assert from "node:assert/strict";
import { Floater, QuadFloater } from "cozywater";
import { test } from "vitest";

const slope = (x, z, t) => x + 2 * z + t;
const state = (f) => [f.y, f.pitch, f.roll];
const quad = (ease, heightAt = slope) => new QuadFloater(heightAt, { radius: 1, tilt: 0.8, ease });
const run = (f, steps, dt) => {
  for (let i = 0; i < steps; i++) f.update(2, 3, 0.4, 4, dt);
  return state(f);
};
const close = (actual, expected, limit) => {
  for (const [i, value] of actual.entries())
    assert.ok(Math.abs(value - expected[i]) <= limit, `${actual} against ${expected}`);
};
const target = run(quad(1), 1);

test("floater without dt applies ease once per call", () => {
  for (const ease of [0, 0.22, 0.5, 1, 1.5]) {
    const f = quad(ease);
    const expected = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      f.update(2, 3, 0.4, 4);
      for (const axis of expected.keys()) expected[axis] += (target[axis] - expected[axis]) * ease;
      assert.deepEqual(state(f), expected);
    }
  }
});

test("floater with a 1/60 s dt matches the call without dt", () => {
  for (const ease of [0, 0.01, 0.22, 0.5, 0.99, 1])
    close(run(quad(ease), 20, 1 / 60), run(quad(ease), 20), 1e-12);
});

test("floater settles equally at any frame rate over a still target", () => {
  for (const ease of [0.01, 0.05, 0.22]) {
    const reference = run(quad(ease), 60, 1 / 60);
    for (const rate of [30, 144]) close(run(quad(ease), rate, 1 / rate), reference, 1e-9);
  }
});

test("floater takes a long step without overshoot", () => {
  const ease = 0.001;
  const left = (1 - ease) ** 600;
  const actual = run(quad(ease), 1, 10);
  close(
    actual,
    target.map((value) => value * (1 - left)),
    1e-12,
  );
  for (const [i, value] of actual.entries()) assert.ok(Math.abs(value) < Math.abs(target[i]));
});

test("floater ignores a zero dt", () => {
  for (const ease of [0, 0.22, 1, 1.5]) {
    let height = slope;
    const f = quad(ease, (...args) => height(...args));
    assert.deepEqual(run(f, 1, 0), [0, 0, 0]);
    const before = run(f, 1);
    height = () => Number.NaN;
    assert.deepEqual(run(f, 1, 0), before);
  }
});

test("floater clamps the ease range for a positive dt", () => {
  for (const dt of [1 / 144, 1 / 30]) {
    assert.deepEqual(run(quad(0), 1, dt), [0, 0, 0]);
    assert.deepEqual(run(quad(1), 1, dt), target);
    assert.deepEqual(run(quad(1.5), 1, dt), target);
  }
});

test("floater rejects an invalid dt and keeps its state", () => {
  const water = { heightAt: (x, z) => slope(x, z, 0) };
  const hull = new Floater(water, { radius: 1, tilt: 0.8, ease: 0.5 });
  hull.update({ x: 2, z: 3 }, 0.4);
  const f = quad(0.5);
  const before = run(f, 1);
  const hullBefore = state(hull);
  for (const dt of [-1, -Number.MIN_VALUE, Number.NaN, Infinity, -Infinity]) {
    assert.throws(() => f.update(9, 9, 1, 9, dt), /Expected non-negative seconds/);
    assert.throws(() => hull.update({ x: 9, z: 9 }, 1, dt), /Expected non-negative seconds/);
    assert.deepEqual(state(f), before);
    assert.deepEqual(state(hull), hullBefore);
  }
});

test("public floater forwards dt and still recovers from dry land", () => {
  let height = (x, z) => slope(x, z, 4);
  const hull = new Floater(
    { heightAt: (x, z) => height(x, z) },
    { radius: 1, tilt: 0.8, ease: 0.22 },
  );
  const step = (dt) => hull.update({ x: 2, z: 3 }, 0.4, dt);
  step(1 / 30);
  assert.deepEqual(state(hull), run(quad(0.22), 1, 1 / 30));
  const { y } = hull;
  height = () => Number.NaN;
  for (let i = 0; i < 60; i++) step(1 / 30);
  close(state(hull), [y, 0, 0], 1e-9);
  height = (x, z) => slope(x, z, 4);
  for (let i = 0; i < 60; i++) step(1 / 30);
  close(state(hull), target, 1e-9);
});
