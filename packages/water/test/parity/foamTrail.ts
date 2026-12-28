import { WebGLRenderer } from "three";
import { WebGPURenderer } from "three/webgpu";
import { FoamRibbons, resolveFoamTrail } from "../../src/core/foamTrail.js";
import { WakeState } from "../../src/core/wakeState.js";
import { FoamTrailMap as GPUMap } from "../../src/tsl/foamTrail.js";
import { FoamTrailMap as GLMap } from "../../src/webgl2/foamTrail.js";
import { STEP, seamScenes } from "./paths.js";
import { HULL } from "./seamMetric.js";

/** The same ribbons drawn by both renderers, compared in 8-bit levels. */
export async function foamTrail() {
  const gpu = new WebGPURenderer();
  await gpu.init();
  if (!("isWebGPUBackend" in gpu.backend)) {
    gpu.dispose();
    throw Error("Expected WebGPU");
  }
  const gl = new WebGLRenderer();
  const ribbons = new FoamRibbons();
  const a = new GLMap(ribbons),
    b = new GPUMap(ribbons);
  const results = [];
  try {
    for (const name of ["straight-5.6", "uturn-4m-5.6", "circle-2m-5.6", "reverse-3"]) {
      const scene = seamScenes().find((s) => s.name === name);
      if (!scene) throw Error(`Missing path ${name}`);
      const state = new WakeState(a.target.texture);
      state.foam = ribbons;
      for (const pose of scene.poses.slice(0, (scene.captures[1] ?? 0) + 1))
        state.setSources(
          [
            {
              ...pose,
              ...HULL,
              id: "boat",
              reserved: true,
              strength: 1,
              footprint: "box",
              foamTrail: resolveFoamTrail(true),
            },
          ],
          STEP,
          pose.x,
          pose.z,
        );
      a.render(gl);
      b.render(gpu);
      const { width } = a.target;
      const ref = new Uint8Array(width * width * 4);
      gl.readRenderTargetPixels(a.target, 0, 0, width, width, ref);
      const raw = await gpu.readRenderTargetPixelsAsync(b.target, 0, 0, width, width);
      const data = new Uint8Array(raw.buffer, raw.byteOffset, ref.length);
      let [peak, max, sum, foam] = [0, 0, 0, 0];
      for (let i = 0; i < ref.length; i++) {
        if (i % 4 === 3) continue;
        const expected = ref[i] ?? 0,
          diff = Math.abs(expected - (data[i] ?? 0));
        if (expected) foam++;
        peak = Math.max(peak, expected);
        max = Math.max(max, diff);
        sum += diff;
      }
      results.push({ name, rows: ribbons.rows, peak, foam, max, mean: sum / foam });
      state.dispose();
    }
    return results;
  } finally {
    for (const item of [a, b, gl, gpu]) item.dispose();
  }
}
