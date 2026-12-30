import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { glRows, judge, summarize } from "./replay.mjs";

afterEach(() => vi.unstubAllGlobals());

test("a pass is free only when it drew nothing, and a missing timestamp is an error", () => {
  const rows = [
    { wake: [1, 1], surface: [4, 1] },
    { wake: [0.002, 0], surface: [2, 1] },
    { solver: [0.5, 0], surface: [3, 1] },
  ];
  const { wake, surface, solver, trail, total } = summarize(rows);
  assert.deepEqual(wake, { mean: 1 / 3, median: 0, p95: 1, draws: [0, 1] });
  assert.deepEqual(surface, { mean: 3, median: 3, p95: 4, draws: [1, 1] });
  assert.equal(solver.p95, 0.5);
  assert.deepEqual(trail, { mean: 0, median: 0, p95: 0, draws: [0, 0] });
  assert.deepEqual(total, { mean: 10.5 / 3, median: 3.5, p95: 5 });
  assert.throws(() => summarize([{ wake: [null, 1] }]), /Missing wake timestamp/);
});

test("a saving counts only when every pair saves 0.03 ms", () => {
  const pair = (old, next) => [
    { mean: old, p95: old },
    { mean: next, p95: next },
  ];
  assert(judge([pair(1, 0.95), pair(1, 0.96)]).saved);
  assert(!judge([pair(1, 0.5), pair(1, 0.98)]).saved);
  assert(!judge([pair(1, 0.98), pair(1, 0.98)]).saved);
  assert(!judge([pair(1, 0.5), pair(1, 1.01)]).saved);
  assert(judge([pair(1, 1.05), pair(1, 1.05)]).slower);
  assert(!judge([pair(1, 1.01), pair(1, 1.01)]).slower);
});

test("WebGL2 replay times every pass after the warm-up and restores the page", async () => {
  const render = { calls: 0 };
  const draw = () => {
    render.calls++;
  };
  const probe = {};
  const gl = {
    getExtension: () => ({ TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }),
    getParameter: () => false,
    createQuery: () => ({}),
    beginQuery() {},
    endQuery() {},
    deleteQuery() {},
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    getQueryParameter: (_, name) => name === 1 || 1e6,
  };
  const field = { render() {} };
  const water = {
    mesh: { onBeforeRender() {}, onAfterRender() {} },
    reflection: { render: draw },
    foamTrail: { render: draw },
    options: { sources: { field } },
  };
  const { render: idle } = field;
  const renderer = { getContext: () => gl, info: { render } };
  vi.stubGlobal("window", { demo: { probe, renderer, water } });
  vi.stubGlobal("document", { hasFocus: () => true, hidden: false });
  const run = glRows({ warmup: 1, frames: 2 });
  assert.equal(probe.playing, true);
  for (let i = 0; i < 3; i++) {
    probe.before();
    water.reflection.render();
    field.render();
    water.foamTrail.render();
    water.mesh.onBeforeRender();
    draw();
    water.mesh.onAfterRender();
    probe.after();
  }
  const frame = { mirror: [1, 1], wake: [1, 0], trail: [1, 1], surface: [1, 1] };
  assert.deepEqual(await run, [frame, frame]);
  assert.equal(water.reflection.render, draw);
  assert.equal(field.render, idle);
  assert.deepEqual(probe, { playing: false });
});
