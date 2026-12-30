// Pass timing for the replay benchmark (replay-bench.mjs). glRows and gpuRows run inside the demo
// page. They start the replay, let it warm up and return, for every frame after that, the GPU time
// (ms) and the draws of each pass: { wake: [ms, draws], ... }. "cpu" is the time water.update takes.
export const PASSES = ["solver", "mirror", "wake", "trail", "surface"];

export async function glRows({ warmup, frames }) {
  const { probe, renderer, water } = window.demo;
  const gl = renderer.getContext();
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  if (!timer) throw Error("No GPU timer");
  const { mesh, update } = water;
  const rows = [],
    pending = [],
    undo = [];
  let row,
    draws,
    seen = 0,
    problem;
  const begin = (kind) => {
    const query = gl.createQuery();
    pending.push({ query, kind, row });
    gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    draws = renderer.info.render.calls;
  };
  const end = (kind) => {
    gl.endQuery(timer.TIME_ELAPSED_EXT);
    row[kind] = [null, renderer.info.render.calls - draws];
  };
  const wrap = (owner, key, kind) => {
    if (!owner) return;
    const original = owner[key];
    owner[key] = function (...args) {
      if (!row) return original.apply(this, args);
      begin(kind);
      try {
        return original.apply(this, args);
      } finally {
        end(kind);
      }
    };
    undo.push(() => {
      owner[key] = original;
    });
  };
  wrap(water.field, "update", "solver");
  wrap(water.reflection, "render", "mirror");
  wrap(water.options.sources.field, "render", "wake");
  wrap(water.foamTrail, "render", "trail");
  water.update = function (dt) {
    const start = performance.now();
    update.call(this, dt);
    if (row) row.cpu = [performance.now() - start, 0];
  };
  const { onBeforeRender, onAfterRender } = mesh;
  mesh.onBeforeRender = function (...args) {
    if (row) begin("surface");
    onBeforeRender.apply(this, args);
  };
  mesh.onAfterRender = function (...args) {
    onAfterRender.apply(this, args);
    if (row) end("surface");
  };
  const collect = () => {
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) problem = "disjoint timer";
    while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
      const done = pending.shift();
      done.row[done.kind][0] = gl.getQueryParameter(done.query, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(done.query);
    }
  };
  try {
    await new Promise((done) => {
      probe.before = () => {
        if (!document.hasFocus() || document.hidden) problem = "window lost focus";
        collect();
        if (seen++ < warmup || rows.length === frames) return;
        row = {};
        rows.push(row);
      };
      probe.after = () => {
        row = undefined;
        if (rows.length === frames) done();
      };
      probe.playing = true;
    });
    for (let i = 0; pending.length && i < 200; i++) {
      await new Promise((done) => setTimeout(done, 10));
      collect();
    }
  } finally {
    probe.playing = false;
    delete probe.before;
    delete probe.after;
    Object.assign(mesh, { onBeforeRender, onAfterRender });
    delete water.update;
    for (const restore of undo) restore();
  }
  if (problem) throw Error(`Invalid run: ${problem}`);
  return rows;
}

// "surface" is the whole render pass that contains the water, and "frame" adds up all passes.
export async function gpuRows({ warmup, frames }) {
  const { probe, renderer, scene, water } = window.demo;
  const { backend } = renderer;
  const { device, draw } = backend;
  if (!device.features.has("timestamp-query")) throw Error("No GPU timer");
  let mesh = water?.mesh;
  scene.traverse((o) => {
    if (o.geometry?.userData.segs) mesh ??= o;
  });
  const names = { "water-reflection": "mirror", "wake-field": "wake", "foam-trail": "trail" };
  const proto = GPUCommandEncoder.prototype;
  const { beginRenderPass, beginComputePass } = proto;
  const count = 256;
  const querySet = device.createQuerySet({ type: "timestamp", count });
  const resolved = device.createBuffer({
    size: count * 8,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  });
  const tags = new WeakMap(),
    rows = [],
    pending = [];
  let passes,
    cpu,
    seen = 0,
    problem;
  // The Tarn pages do not expose their water.
  const update = water?.update;
  if (water)
    water.update = function (dt) {
      const start = performance.now();
      update.call(this, dt);
      cpu = [performance.now() - start, 0];
    };
  const timed = (original, kind) =>
    function (descriptor = {}) {
      if (!passes) return original.call(this, descriptor);
      const i = passes.length * 2;
      if (i >= count || descriptor.timestampWrites) problem = "too many passes";
      const pass = original.call(this, {
        ...descriptor,
        timestampWrites: { querySet, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 },
      });
      const tag = { kind: kind ?? names[renderer.getRenderTarget()?.texture.name], draws: 0 };
      tags.set(pass, tag);
      passes.push(tag);
      return pass;
    };
  proto.beginRenderPass = timed(beginRenderPass);
  proto.beginComputePass = timed(beginComputePass, "solver");
  backend.draw = function (object, info) {
    const tag = tags.get(this.get(object.context).currentPass);
    const before = info.render.drawCalls;
    draw.call(this, object, info);
    if (!tag) return;
    if (object.object === mesh) tag.kind = "surface";
    tag.draws += info.render.drawCalls - before;
  };
  async function collect(timedPasses, row) {
    const size = timedPasses.length * 16;
    const read = device.createBuffer({
      size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = device.createCommandEncoder();
    encoder.resolveQuerySet(querySet, 0, timedPasses.length * 2, resolved, 0);
    encoder.copyBufferToBuffer(resolved, 0, read, 0, size);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const times = new BigUint64Array(read.getMappedRange());
    row.frame = [0, 0];
    for (const [i, { kind, draws }] of timedPasses.entries()) {
      const ms = Number(times[2 * i + 1] - times[2 * i]) / 1e6;
      if (!(ms >= 0) || !times[2 * i]) problem = "missing or reversed timestamp";
      for (const key of ["frame", kind]) {
        if (!key) continue;
        row[key] ??= [0, 0];
        row[key][0] += ms;
        row[key][1] += draws;
      }
    }
    read.destroy();
  }
  try {
    await new Promise((done) => {
      probe.before = () => {
        if (!document.hasFocus() || document.hidden) problem = "window lost focus";
        if (seen++ >= warmup && rows.length < frames) passes = [];
      };
      probe.after = () => {
        if (!passes) return;
        const row = cpu ? { cpu } : {};
        rows.push(row);
        pending.push(collect(passes, row));
        passes = undefined;
        if (rows.length === frames) done();
      };
      probe.playing = true;
    });
    await Promise.all(pending);
  } finally {
    probe.playing = false;
    delete probe.before;
    delete probe.after;
    backend.draw = draw;
    if (water) delete water.update;
    Object.assign(proto, { beginRenderPass, beginComputePass });
    resolved.destroy();
    querySet.destroy();
  }
  if (problem) throw Error(`Invalid run: ${problem}`);
  return rows;
}

/** Mean, median and p95 (ms) of each pass, and its fewest and most draws in a frame. */
export function summarize(rows) {
  // Compute passes and the CPU have no draws. Any other pass is free only if it drew nothing.
  const time = (row, kind) => {
    const [ms, draws] = row[kind] ?? [0, 0];
    if (draws === 0 && kind !== "solver" && kind !== "cpu") return 0;
    if (!Number.isFinite(ms)) throw Error(`Missing ${kind} timestamp`);
    return ms;
  };
  const result = {};
  // A pass that one build never runs still gets its zeros.
  for (const kind of new Set([...PASSES, ...rows.flatMap((row) => Object.keys(row))])) {
    const draws = rows.map((row) => row[kind]?.[1] ?? 0);
    result[kind] = {
      ...stats(rows.map((row) => time(row, kind))),
      draws: [Math.min(...draws), Math.max(...draws)],
    };
  }
  result.total = stats(rows.map((row) => PASSES.reduce((sum, kind) => sum + time(row, kind), 0)));
  return result;
}

function stats(times) {
  const sorted = [...times].sort((a, b) => a - b);
  return {
    mean: average(times),
    median: sorted[Math.ceil(0.5 * times.length) - 1],
    p95: sorted[Math.ceil(0.95 * times.length) - 1],
  };
}

const average = (values) => values.reduce((a, b) => a + b, 0) / values.length;

/** The least saving (ms) that counts, and the most a scene may lose. */
export const STEP_MS = 0.03;

/** Old against new over pairs of runs. Saved: by enough in every pair. */
export function judge(pairs) {
  const mean = pairs.map(([old, next]) => old.mean - next.mean);
  const p95 = pairs.map(([old, next]) => old.p95 - next.p95);
  const saving = average(mean),
    savingP95 = average(p95);
  return {
    old: average(pairs.map(([old]) => old.mean)),
    new: average(pairs.map(([, next]) => next.mean)),
    mean,
    p95,
    saving,
    savingP95,
    saved: mean.every((ms) => ms >= STEP_MS),
    slower: saving <= -STEP_MS || savingP95 <= -STEP_MS,
  };
}
