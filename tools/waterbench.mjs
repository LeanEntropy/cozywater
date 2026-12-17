// Run inside the demo page. Timer scopes are siblings. Summing each frame
// before computing percentiles preserves covariance between passes.
export function waterPasses() {
  const { probe, renderer, water } = window.demo;
  const gl = renderer.getContext();
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  if (!timer) return null;
  const pending = [],
    rows = [];
  const mesh = water.mesh;
  const mirror = water.reflection;
  const field = water.options.sources.field;
  const patch = water.field;
  const previous = {
    update: patch?.update,
    mirror: mirror.render,
    wake: field.render,
    before: mesh.onBeforeRender,
    after: mesh.onAfterRender,
  };
  let start,
    last,
    active,
    calls,
    triangles,
    finished = false,
    invalid = false;
  function begin(pass) {
    const q = gl.createQuery();
    pending.push({ q, pass, row: active });
    gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
    calls = renderer.info.render.calls;
    triangles = renderer.info.render.triangles;
  }
  function end() {
    gl.endQuery(timer.TIME_ELAPSED_EXT);
    active.calls += renderer.info.render.calls - calls;
    active.triangles += renderer.info.render.triangles - triangles;
  }
  function wrap(pass, fn) {
    return function (...args) {
      if (!active) return fn.apply(this, args);
      begin(pass);
      try {
        return fn.apply(this, args);
      } finally {
        end();
      }
    };
  }
  if (patch) patch.update = wrap("solver", previous.update);
  mirror.render = wrap("mirror", previous.mirror);
  field.render = wrap("wake", previous.wake);
  // Includes the opaque colour and depth blit and the inline shore fragment code.
  mesh.onBeforeRender = function (...args) {
    if (active) begin("surface");
    previous.before.apply(this, args);
  };
  mesh.onAfterRender = function (...args) {
    previous.after.apply(this, args);
    if (active) end();
  };
  function restore() {
    if (patch) patch.update = previous.update;
    mirror.render = previous.mirror;
    field.render = previous.wake;
    mesh.onBeforeRender = previous.before;
    mesh.onAfterRender = previous.after;
    delete probe.before;
    delete probe.after;
  }
  return new Promise((resolve, reject) => {
    probe.before = (now) => {
      if (!document.hasFocus() || document.hidden || gl.getParameter(timer.GPU_DISJOINT_EXT))
        invalid = true;
      while (pending.length && gl.getQueryParameter(pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
        const { q, row, pass } = pending.shift();
        row[pass] = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(q);
      }
      if (finished) {
        if (pending.length && now - last < 3000) return;
        restore();
        if (
          invalid ||
          pending.length ||
          rows.some((r) => !Number.isFinite(r.surface + r.mirror + r.wake + r.solver))
        )
          return reject(Error("Incomplete or disjoint pass timing"));
        const summary = (pass) => {
          const times = rows
            .map((r) => (pass === "total" ? r.surface + r.mirror + r.wake + r.solver : r[pass]))
            .sort((a, b) => a - b);
          return {
            median: times[Math.ceil(0.5 * times.length) - 1],
            p95: times[Math.ceil(0.95 * times.length) - 1],
          };
        };
        resolve({
          elapsed: last - start,
          samples: rows.length,
          calls: Math.max(...rows.map((r) => r.calls)),
          triangles: Math.max(...rows.map((r) => r.triangles)),
          solver: summary("solver"),
          mirror: summary("mirror"),
          wake: summary("wake"),
          surface: summary("surface"),
          total: summary("total"),
          shore: null,
        });
        return;
      }
      start ??= now;
      last = now;
      active = { solver: 0, calls: 0, triangles: 0 };
      rows.push(active);
    };
    probe.after = () => {
      active = null;
      if (last - start >= 10000) finished = true;
    };
  });
}

// Install before navigation. Serialize compile and link explicitly so that
// asynchronous driver work cannot disappear into the first draw. These
// diagnostic wall times include status round trips. Remove hooks before warmup.
export function coldProbe() {
  const proto = WebGL2RenderingContext.prototype;
  const { compileShader, linkProgram } = proto;
  let compile = 0,
    link = 0,
    shaders = 0,
    programs = 0;
  proto.compileShader = function (shader) {
    const start = performance.now();
    compileShader.call(this, shader);
    if (!this.getShaderParameter(shader, this.COMPILE_STATUS))
      throw Error(this.getShaderInfoLog(shader));
    compile += performance.now() - start;
    shaders++;
  };
  proto.linkProgram = function (program) {
    const start = performance.now();
    linkProgram.call(this, program);
    if (!this.getProgramParameter(program, this.LINK_STATUS))
      throw Error(this.getProgramInfoLog(program));
    link += performance.now() - start;
    programs++;
  };
  window.finishCold = (gl, start) => {
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const ready = performance.now();
    Object.assign(proto, { compileShader, linkProgram });
    window.cold = { ready, firstFrame: ready - start, compile, link, shaders, programs };
    delete window.finishCold;
  };
}

export function measure() {
  const { probe, renderer } = window.demo;
  const gl = renderer.isWebGPURenderer ? null : renderer.getContext();
  const timer = gl?.getExtension("EXT_disjoint_timer_query_webgl2");
  const queue = [],
    gpu = [],
    frames = [];
  let first,
    last,
    finished = false,
    invalid = false,
    calls = 0,
    triangles = 0;
  return new Promise((resolve, reject) => {
    function summary(values) {
      values.sort((a, b) => a - b);
      const p = (k) => +values[Math.ceil(k * values.length) - 1].toFixed(3);
      return { samples: values.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) };
    }
    probe.before = (now) => {
      if (!document.hasFocus() || document.hidden) invalid = true;
      if (timer) {
        if (gl.getParameter(timer.GPU_DISJOINT_EXT)) invalid = true;
        while (queue.length && gl.getQueryParameter(queue[0], gl.QUERY_RESULT_AVAILABLE)) {
          const q = queue.shift();
          gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(q);
        }
      }
      if (finished) {
        if (queue.length) return;
        delete probe.before;
        if (invalid || frames.length < 2) return reject(Error("Invalid GPU run"));
        resolve({
          elapsed: last - first,
          fps: (frames.length * 1000) / (last - first),
          frame: summary(frames),
          gpu: timer ? summary(gpu) : null,
          calls,
          triangles,
        });
        return;
      }
      if (last !== undefined) frames.push(now - last);
      first ??= now;
      last = now;
      if (timer) {
        const q = gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
        queue.push(q);
      }
    };
    probe.after = () => {
      if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT);
      calls = Math.max(calls, renderer.info.render.drawCalls ?? renderer.info.render.calls);
      triangles = Math.max(triangles, renderer.info.render.triangles);
      if (last - first >= 10000) {
        finished = true;
        delete probe.after;
      }
    };
  });
}

// Only the diagnostic page installs these hooks. Synchronous creation times
// are API wall times. Waiting for the queue also includes deferred driver work.
export function gpuStartup() {
  const proto = GPUDevice.prototype;
  const { createShaderModule, createRenderPipeline } = proto;
  const cold = { compile: 0, link: 0, shaders: 0, pipelines: 0 };
  function timed(fn, cost, count) {
    return function (...args) {
      const start = performance.now();
      const result = fn.apply(this, args);
      cold[cost] += performance.now() - start;
      cold[count]++;
      return result;
    };
  }
  proto.createShaderModule = timed(createShaderModule, "compile", "shaders");
  proto.createRenderPipeline = timed(createRenderPipeline, "link", "pipelines");
  window.finishGPU = async (device, start) => {
    Object.assign(proto, { createShaderModule, createRenderPipeline });
    delete window.finishGPU;
    await device.queue.onSubmittedWorkDone();
    const ready = performance.now();
    window.cold = { ...cold, ready, firstFrame: ready - start };
  };
}

// r187 splits the opaque pass at the viewport copies. Identify the resumed
// pass by the water draw, independent of shadow, mip and present pass order.
export async function gpuPasses() {
  const { renderer, water, probe } = window.demo;
  const { backend } = renderer;
  const { device, draw } = backend;
  if (!device.features.has("timestamp-query")) return null;
  const proto = GPUCommandEncoder.prototype;
  const { beginRenderPass, beginComputePass } = proto;
  const count = 128;
  const querySet = device.createQuerySet({ type: "timestamp", count });
  const resolve = device.createBuffer({
    size: count * 8,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  });
  const tags = new WeakMap();
  const rows = [],
    pending = [];
  let active,
    first,
    last,
    invalid = false;
  proto.beginRenderPass = function (descriptor) {
    if (!active) return beginRenderPass.call(this, descriptor);
    const i = active.passes.length * 2;
    if (i >= count || descriptor.timestampWrites) {
      invalid = true;
      return beginRenderPass.call(this, descriptor);
    }
    const pass = beginRenderPass.call(this, {
      ...descriptor,
      timestampWrites: { querySet, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 },
    });
    const name = renderer.getRenderTarget()?.texture.name;
    const tag = {
      kind: name === "water-reflection" ? "mirror" : name === "wake-field" ? "wake" : null,
    };
    tags.set(pass, tag);
    active.passes.push(tag);
    return pass;
  };
  // Duckling Cove only dispatches compute for the ripple solver.
  if (beginComputePass)
    proto.beginComputePass = function (descriptor = {}) {
      if (!active) return beginComputePass.call(this, descriptor);
      const i = active.passes.length * 2;
      if (i >= count || descriptor.timestampWrites) {
        invalid = true;
        return beginComputePass.call(this, descriptor);
      }
      active.passes.push({ kind: "solver" });
      return beginComputePass.call(this, {
        ...descriptor,
        timestampWrites: { querySet, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 },
      });
    };
  backend.draw = function (object, info) {
    const tag = tags.get(this.get(object.context).currentPass);
    if (tag && object.object === water.mesh) tag.kind = "surface";
    const { drawCalls, triangles } = info.render;
    draw.call(this, object, info);
    if (active && tag?.kind) {
      active.calls += info.render.drawCalls - drawCalls;
      active.triangles += info.render.triangles - triangles;
    }
  };
  async function collect(row) {
    const n = row.passes.length * 2;
    if (!n) throw Error("Missing WebGPU passes");
    const read = device.createBuffer({
      size: n * 8,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const encoder = device.createCommandEncoder();
      encoder.resolveQuerySet(querySet, 0, n, resolve, 0);
      encoder.copyBufferToBuffer(resolve, 0, read, 0, n * 8);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const times = new BigUint64Array(read.getMappedRange());
      for (const [index, { kind }] of row.passes.entries()) {
        if (!kind) continue;
        const ns = times[index * 2 + 1] - times[index * 2];
        if (ns < 0n) throw Error("Reversed timestamp");
        row[kind] = (row[kind] ?? 0) + Number(ns) / 1e6;
      }
      row.total = row.solver + row.surface + row.mirror + row.wake;
      if (!Number.isFinite(row.total)) throw Error("Incomplete WebGPU timestamps");
    } finally {
      read.destroy();
    }
  }
  try {
    await new Promise((done) => {
      probe.before = (now) => {
        if (!document.hasFocus() || document.hidden) invalid = true;
        first ??= now;
        last = now;
        active = { solver: 0, passes: [], calls: 0, triangles: 0 };
        rows.push(active);
      };
      probe.after = () => {
        pending.push(
          collect(active).catch((error) => {
            invalid = error;
          }),
        );
        active = null;
        if (last - first >= 10000) {
          delete probe.before;
          delete probe.after;
          done();
        }
      };
    });
    await Promise.all(pending);
    if (invalid) throw Error(`Invalid WebGPU capture: ${invalid}`);
    function summary(key) {
      const values = rows.map((row) => row[key]).sort((a, b) => a - b);
      return {
        median: values[Math.ceil(values.length * 0.5) - 1],
        p95: values[Math.ceil(values.length * 0.95) - 1],
      };
    }
    return {
      elapsed: last - first,
      samples: rows.length,
      calls: Math.max(...rows.map((row) => row.calls)),
      triangles: Math.max(...rows.map((row) => row.triangles)),
      solver: summary("solver"),
      mirror: summary("mirror"),
      wake: summary("wake"),
      surface: summary("surface"),
      total: summary("total"),
      shore: null,
    };
  } finally {
    delete probe.before;
    delete probe.after;
    backend.draw = draw;
    proto.beginRenderPass = beginRenderPass;
    if (beginComputePass) proto.beginComputePass = beginComputePass;
    resolve.destroy();
    querySet.destroy();
  }
}
