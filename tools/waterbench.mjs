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
  const previous = {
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
  mirror.render = wrap("mirror", previous.mirror);
  field.render = wrap("wake", previous.wake);
  // Includes the depth blit on High and the inline shore fragment code.
  mesh.onBeforeRender = function (...args) {
    if (active) begin("surface");
    previous.before.apply(this, args);
  };
  mesh.onAfterRender = function (...args) {
    previous.after.apply(this, args);
    if (active) end();
  };
  function restore() {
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
          rows.some((r) => !Number.isFinite(r.surface + r.mirror + r.wake))
        )
          return reject(Error("Incomplete or disjoint pass timing"));
        const summary = (pass) => {
          const times = rows
            .map((r) => (pass === "total" ? r.surface + r.mirror + r.wake : r[pass]))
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
      active = { calls: 0, triangles: 0 };
      rows.push(active);
    };
    probe.after = () => {
      active = null;
      if (last - start >= 10000) finished = true;
    };
  });
}
