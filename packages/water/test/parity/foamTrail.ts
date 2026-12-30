import { type RenderTarget, WebGLRenderer, type WebGLRenderTarget } from "three";
import { WebGPURenderer } from "three/webgpu";
import type { FoamFleet } from "../../src/core/foamFleet.js";
import { resolveFoamTrail } from "../../src/core/foamTrail.js";
import { WakeState } from "../../src/core/wakeState.js";
import { FoamTrailMap as GPUMap } from "../../src/tsl/foamTrail.js";
import { drawFoamTrail, FoamTrailMap as GLMap } from "../../src/webgl2/foamTrail.js";
import { STEP, seamScenes } from "./paths.js";
import { HULL } from "./seamMetric.js";

/** One boat on each of these paths, moved by x and z. */
type Course = readonly [path: string, x: number, z: number];
const runs: [name: string, ...courses: Course[]][] = [
  ...["straight-5.6", "uturn-4m-5.6", "circle-2m-5.6", "reverse-3"].map(
    (path): [string, Course] => [path, [path, 0, 0]],
  ),
  ["crossing", ["eight-5m-5.6", 0, 0], ["uturn-4m-5.6", 0, 2]],
  [
    "four boats",
    ["eight-5m-5.6", 0, 0],
    ["uturn-4m-5.6", 0, 2],
    ["circle-6m-5.6", 6, -8],
    ["straight-5.6", 0, 12],
  ],
];

/** Sail the boats and return their trails. */
function sail(courses: readonly Course[]) {
  const boats = courses.map(([name, x, z], i) => {
    const scene = seamScenes().find((s) => s.name === name);
    if (!scene) throw Error(`Missing path ${name}`);
    return { scene, x, z, id: `boat ${i}` };
  });
  const state = new WakeState(null as never);
  for (const { id } of boats) state.addFoam(id);
  const last = Math.min(...boats.map((b) => b.scene.captures[1] ?? 0));
  for (let i = 0; i <= last; i++) {
    const sources = boats.flatMap(({ scene, x, z, id }) => {
      const pose = scene.poses[i];
      if (!pose) return [];
      const foamTrail = resolveFoamTrail(true);
      const at = { ...pose, x: pose.x + x, z: pose.z + z };
      return [{ ...at, ...HULL, id, strength: 1, footprint: "box" as const, foamTrail }];
    });
    const [first] = sources;
    state.setSources(sources, STEP, first?.x, first?.z);
  }
  const { foam } = state;
  if (!foam) throw Error("Missing foam");
  return foam;
}

async function readers() {
  const gpu = new WebGPURenderer();
  await gpu.init();
  if (!("isWebGPUBackend" in gpu.backend)) {
    gpu.dispose();
    throw Error("Expected WebGPU");
  }
  const gl = new WebGLRenderer();
  // The map must not rely on the host for an empty start.
  gl.autoClear = gpu.autoClear = false;
  return {
    gl,
    gpu,
    readGL(target: WebGLRenderTarget) {
      const { width } = target;
      const data = new Uint8Array(width * width * 4);
      gl.readRenderTargetPixels(target, 0, 0, width, width, data);
      return data;
    },
    async readGPU(target: RenderTarget) {
      const { width } = target;
      const raw = await gpu.readRenderTargetPixelsAsync(target, 0, 0, width, width);
      return new Uint8Array(raw.buffer, raw.byteOffset, width * width * 4);
    },
  };
}

/** The same trails drawn by both renderers, compared in 8-bit levels. With several boats every
 * channel must also hold the most that any of them has there on its own: `extra` is the error. */
export async function foamTrail() {
  const { gl, gpu, readGL, readGPU } = await readers();
  const results = [];
  try {
    for (const [name, ...courses] of runs) {
      const fleet = sail(courses);
      const a = new GLMap(fleet),
        b = new GPUMap(fleet);
      // A trail elsewhere first. Nothing of it may stay.
      const [x] = fleet.frame;
      fleet.frame[0] += 3;
      a.render(gl);
      b.render(gpu);
      fleet.frame[0] = x;
      a.render(gl);
      b.render(gpu);
      const ref = readGL(a.target);
      const data = await readGPU(b.target);
      const rgb = (i: number) => i % 4 !== 3;
      let [peak, max, sum, foam] = [0, 0, 0, 0];
      ref.forEach((expected, i) => {
        if (!rgb(i)) return;
        const diff = Math.abs(expected - (data[i] ?? 0));
        if (expected) foam++;
        peak = Math.max(peak, expected);
        max = Math.max(max, diff);
        sum += diff;
      });
      let extra = 0;
      const drawn = fleet.ribbons.filter((r) => r.rows > 1);
      if (drawn.length !== courses.length) throw Error(`Missing boats in ${name}`);
      if (drawn.length > 1) {
        const most = new Uint8Array(ref.length);
        for (const one of drawn) {
          for (const other of drawn) other.share = other === one ? 1 : 0;
          a.render(gl);
          readGL(a.target).forEach((v, i) => {
            most[i] = Math.max(most[i] ?? 0, v);
          });
        }
        ref.forEach((v, i) => {
          if (rgb(i)) extra = Math.max(extra, Math.abs(v - (most[i] ?? 0)));
        });
      }
      const size = a.target.width;
      results.push({ name, size, rows: fleet.rows, peak, foam, max, mean: sum / foam, extra });
      for (const map of [a, b]) map.dispose();
    }
    return { results, ...boatsComeAndGo(gl) };
  } finally {
    for (const item of [gl, gpu]) item.dispose();
  }
}

/** Boats 0, 1, 2, 1, 0: the sizes of the map, how often the water needs a new shader, and the
 * textures and geometries left behind. */
function boatsComeAndGo(gl: WebGLRenderer) {
  const sizes: number[] = [];
  let shaders = 0;
  const surface = { setFoamTrail: () => shaders++ };
  const state = new WakeState(null as never);
  const { textures, geometries } = gl.info.memory;
  let map: GLMap | undefined;
  const boat = { dirX: 1, dirZ: 0, speed: 6, strength: 1, halfWidth: 0.7, halfLength: 1.9 };
  const draw = (count: number) => {
    for (let i = 0; i < 60; i++) {
      const sources = ["a", "b"].slice(0, count).map((id, k) => {
        return { ...boat, id, x: i * 6 * STEP, z: 8 * k, foamTrail: resolveFoamTrail(true) };
      });
      state.setSources(sources, STEP, 0, 0);
      map = drawFoamTrail(gl, state.foam as FoamFleet | undefined, map, surface);
    }
    sizes.push(map?.target.width ?? 0);
  };
  draw(0);
  state.addFoam("a");
  draw(1);
  state.addFoam("b");
  draw(2);
  state.removeFoam("b");
  draw(1);
  state.removeFoam("a");
  draw(0);
  const { memory } = gl.info;
  const left = [memory.textures - textures, memory.geometries - geometries];
  return { sizes, shaders, left };
}
