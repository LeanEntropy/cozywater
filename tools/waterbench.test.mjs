import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { coldProbe, gpuPasses, gpuStartup, waterPasses } from "./waterbench.mjs";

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
    if (water.field) times.push(2, 8, 1, 1, 2, 1, 8, 1, 2, 1, 1, 8);
    else times.push(8, 1, 1, 1, 8, 1, 1, 1, 8);
    const result = waterPasses();
    for (const t of [0, 5000, 10000]) {
      probe.before(t);
      water.field?.update();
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
  water.field = { update: draw };
  const interactive = await run();
  assert.equal(interactive.total.median, 12);
  assert.equal(interactive.solver.median, 2);
  assert.equal(water.field.update, draw);
  invalid = true;
  await assert.rejects(run(), /disjoint/);
});

test("WebGPU startup waits for submission and restores creation hooks", async () => {
  class Device {
    createShaderModule() {
      return 1;
    }
    createRenderPipeline() {
      return 2;
    }
  }
  vi.stubGlobal("GPUDevice", Device);
  vi.stubGlobal("window", {});
  const device = new Device();
  const { createShaderModule, createRenderPipeline } = device;
  gpuStartup();
  assert.equal(device.createShaderModule(), 1);
  assert.equal(device.createRenderPipeline(), 2);
  let finish;
  device.queue = {
    onSubmittedWorkDone: () =>
      new Promise((done) => {
        finish = done;
      }),
  };
  const startup = window.finishGPU(device, performance.now());
  assert.equal(window.cold, undefined);
  assert.equal(device.createShaderModule, createShaderModule);
  assert.equal(device.createRenderPipeline, createRenderPipeline);
  finish();
  await startup;
  assert.equal(window.cold.shaders, 1);
  assert.equal(window.cold.pipelines, 1);
  assert.equal(window.finishGPU, undefined);
});

test("WebGPU timestamps skip unsupported devices and separate water from opaque draws", async () => {
  const probe = {},
    mesh = {};
  let name, currentPass;
  const device = { features: new Set() };
  const backend = {
    device,
    get: () => ({ currentPass }),
    draw(_, info) {
      info.render.drawCalls++;
      info.render.triangles += 2;
    },
  };
  const renderer = { backend, getRenderTarget: () => ({ texture: { name } }) };
  vi.stubGlobal("window", { demo: { probe, renderer, water: { mesh } } });
  assert.equal(await gpuPasses(), null);
  device.features.add("timestamp-query");
  vi.stubGlobal("document", { hasFocus: () => true, hidden: false });
  vi.stubGlobal("GPUBufferUsage", {});
  vi.stubGlobal("GPUMapMode", {});
  class Encoder {
    beginRenderPass({ timestampWrites: w }) {
      assert.equal(w.endOfPassWriteIndex, w.beginningOfPassWriteIndex + 1);
      return {};
    }
    beginComputePass(d) {
      return beginRenderPass.call(this, d);
    }
    resolveQuerySet() {}
    copyBufferToBuffer() {}
    finish() {}
  }
  vi.stubGlobal("GPUCommandEncoder", Encoder);
  const destroy = vi.fn();
  Object.assign(device, {
    queue: { submit() {} },
    createCommandEncoder: () => new Encoder(),
    createQuerySet: () => ({ destroy }),
    createBuffer: () => ({
      destroy,
      mapAsync: async () => {},
      getMappedRange: () =>
        new BigUint64Array([
          0n,
          1000000n,
          0n,
          2000000n,
          0n,
          9000000n,
          0n,
          3000000n,
          0n,
          500000n,
          0n,
          250000n,
        ]).buffer,
    }),
  });
  const { beginRenderPass, beginComputePass } = Encoder.prototype;
  const { draw } = backend;
  for (const hidden of [false, true]) {
    document.hidden = hidden;
    const run = gpuPasses();
    for (const now of [0, 10000]) {
      probe.before(now);
      const info = { render: { drawCalls: 0, triangles: 0 } };
      for (const target of ["wake-field", "water-reflection", "opaque", "surface"]) {
        name = target;
        currentPass = new Encoder().beginRenderPass({});
        backend.draw({ object: name === "surface" ? mesh : {} }, info);
      }
      new Encoder().beginComputePass();
      new Encoder().beginComputePass();
      probe.after();
    }
    if (hidden) await assert.rejects(run, /Invalid WebGPU/);
    else {
      const result = await run;
      assert.equal(result.calls, 3);
      assert.equal(result.triangles, 6);
      assert.equal(result.wake.median, 1);
      assert.equal(result.mirror.median, 2);
      assert.equal(result.surface.median, 3);
      assert.equal(result.solver.median, 0.75);
      assert.equal(result.total.p95, 6.75);
    }
    assert.equal(Encoder.prototype.beginComputePass, beginComputePass);
    assert.equal(backend.draw, draw);
    assert.equal(Encoder.prototype.beginRenderPass, beginRenderPass);
    assert.deepEqual(probe, {});
  }
  assert.equal(destroy.mock.calls.length, 8);
});
