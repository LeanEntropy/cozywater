import { Water } from "cozywater";
import { Water as GPUWater } from "cozywater/webgpu";
import * as T from "three";
import { WebGPURenderer } from "three/webgpu";
import { nativeAdapter } from "./seams.js";

const SIZE = 256;

/** Seen from above, the water over a beach that falls 8 cm a metre, in both renderers. Returns the
 * largest and mean difference in 8-bit levels, per strip of equal depth. */
export async function shallows() {
  const scene = new T.Scene();
  scene.background = new T.Color("#89bed5");
  const sun = new T.DirectionalLight("#ffdea7", 2.35);
  sun.position.set(-13, 15, 9);
  scene.add(sun, new T.HemisphereLight("#d1e7ff", "#ffdaa3", 1.95));
  const camera = new T.PerspectiveCamera(43, 1, 0.08, 100);
  camera.position.set(0, 9, 7);
  camera.lookAt(0, 0, 4);
  camera.updateMatrixWorld();
  const options = {
    scene,
    camera,
    bounds: { size: 32 },
    preset: "lake" as const,
    quality: "high" as const,
    reflection: false as const,
    wake: false as const,
    shore: { source: { heightmap: (_: number, z: number) => -0.08 * z, resolution: 0.5 } },
  };
  const copy = new OffscreenCanvas(SIZE, SIZE).getContext("2d", { willReadFrequently: true });
  if (!copy) throw Error("Missing canvas");
  const read = (canvas: HTMLCanvasElement) => {
    copy.drawImage(canvas, 0, 0);
    return copy.getImageData(0, 0, SIZE, SIZE).data;
  };

  const gl = new T.WebGLRenderer();
  gl.setSize(SIZE, SIZE, false);
  const water = new Water({ ...options, renderer: gl });
  await water.ready;
  water.update(0);
  gl.render(scene, camera);
  const reference = read(gl.domElement);
  water.dispose();
  gl.dispose();

  const gpu = new WebGPURenderer();
  await gpu.init();
  nativeAdapter(gpu);
  gpu.setSize(SIZE, SIZE, false);
  const native = new GPUWater({ ...options, renderer: gpu });
  await native.ready;
  native.update(0);
  gpu.render(scene, camera);
  const pixels = read(gpu.domElement);
  native.dispose();
  gpu.dispose();

  const point = new T.Vector3();
  return [0.1, 0.2, 0.3, 0.6].map((depth) => {
    const { y } = point.set(0, 0, depth / 0.08).project(camera);
    const row = Math.round((0.5 - 0.5 * y) * SIZE);
    const from = 4 * SIZE * (row - 2),
      to = 4 * SIZE * (row + 3);
    let max = 0,
      sum = 0,
      green = 0;
    for (let i = from; i < to; i++) {
      if (i % 4 === 3) continue;
      const error = Math.abs((pixels[i] ?? 0) - (reference[i] ?? 0));
      max = Math.max(max, error);
      sum += error;
      if (i % 4 === 1) green += reference[i] ?? 0;
    }
    return { depth, green: green / (5 * SIZE), max, mean: sum / (15 * SIZE) };
  });
}
