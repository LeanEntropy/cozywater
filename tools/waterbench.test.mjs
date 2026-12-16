import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { coldProbe, waterPasses } from "./waterbench.mjs";

afterEach(() => vi.unstubAllGlobals());

test("startup diagnostics block for status then restore the native hooks", () => {
  const order = [];
  class Context {
    compileShader() {
      order.push("compile");
    }
    getShaderParameter() {
      order.push("compiled");
      return true;
    }
    linkProgram() {
      order.push("link");
    }
    getProgramParameter() {
      order.push("linked");
      return true;
    }
    readPixels() {
      order.push("readback");
    }
  }
  vi.stubGlobal("WebGL2RenderingContext", Context);
  vi.stubGlobal("window", {});
  const gl = new Context();
  const { compileShader, linkProgram } = gl;
  coldProbe();
  gl.compileShader();
  gl.linkProgram();
  window.finishCold(gl, performance.now());
  assert.deepEqual(order, ["compile", "compiled", "link", "linked", "readback"]);
  assert.equal(window.cold.shaders, 1);
  assert.equal(window.cold.programs, 1);
  assert.equal(gl.compileShader, compileShader);
  assert.equal(gl.linkProgram, linkProgram);
  assert.equal(window.finishCold, undefined);
});

test("sum per frame before taking percentiles and reject disjoint runs", async () => {
  const render = { calls: 0, triangles: 0 };
  function draw() {
    render.calls++;
    render.triangles += 2;
  }
  const reflection = { render: draw },
    field = { render: draw };
  const mesh = { onBeforeRender() {}, onAfterRender() {} };
  const probe = {};
  let invalid = false;
  const times = [];
  const gl = {
    getExtension: () => ({}),
    getParameter: () => invalid,
    createQuery: () => ({ value: times.shift() * 1e6 }),
    beginQuery() {},
    endQuery() {},
    deleteQuery() {},
    QUERY_RESULT_AVAILABLE: 1,
    getQueryParameter: (q, param) => (param === 1 ? true : q.value),
  };
  const renderer = { getContext: () => gl, info: { render } };
  const water = { mesh, reflection, options: { sources: { field } } };
  vi.stubGlobal("window", { demo: { probe, renderer, water } });
  vi.stubGlobal("document", { hasFocus: () => true });
  function run() {
    times.push(8, 1, 1, 1, 8, 1, 1, 1, 8);
    const result = waterPasses();
    for (const t of [0, 5000, 10000]) {
      probe.before(t);
      reflection.render();
      field.render();
      mesh.onBeforeRender();
      draw();
      mesh.onAfterRender();
      probe.after();
    }
    probe.before(10016);
    assert.equal(reflection.render, draw);
    assert.equal(field.render, draw);
    assert.deepEqual(probe, {});
    return result;
  }
  const result = await run();
  assert.deepEqual(result.total, { median: 10, p95: 10 });
  assert.equal(result.calls, 3);
  assert.equal(result.triangles, 6);
  assert.equal(result.shore, null);
  invalid = true;
  await assert.rejects(run(), /disjoint/);
});
