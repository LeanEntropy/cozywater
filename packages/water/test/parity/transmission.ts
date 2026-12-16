import { cameraPosition, float, positionWorld, uniform, vec3, vec4 } from "three/tsl";
import * as T from "three/webgpu";
import { opaqueHit, visibilityAt } from "../../src/tsl/transmission.js";

// Compare real geometry in the opaque depth buffer with an independently
// specified bed at the same depth. Blue confirms which path was sampled.
export async function transmission() {
  const renderer = new T.WebGPURenderer();
  await renderer.init();
  if (!("isWebGPUBackend" in renderer.backend && renderer.backend.isWebGPUBackend)) {
    renderer.dispose();
    throw Error("Native WebGPU required");
  }
  const required = new URLSearchParams(location.search).get("gpu");
  const device = (renderer.backend as unknown as { device: { adapterInfo: { vendor: string } } })
    .device;
  if (required && !new RegExp(required, "i").test(device.adapterInfo.vendor)) {
    renderer.dispose();
    throw Error("Unexpected WebGPU device");
  }
  const camera = new T.PerspectiveCamera(45, 1, 0.08, 320);
  camera.position.set(0, 4, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const scene = new T.Scene();
  const geometry = new T.PlaneGeometry(10, 10).rotateX(-Math.PI / 2);
  const object = new T.Mesh(geometry, new T.MeshBasicMaterial());
  const material = new T.MeshBasicNodeMaterial();
  const water = new T.Mesh(geometry, material);
  water.renderOrder = 1;
  scene.add(object, water);
  const target = new T.RenderTarget(64, 64);
  const depth = uniform(0),
    absorb = uniform(0);
  const eye = cameraPosition.sub(positionWorld);
  const hit = opaqueHit(float(3), eye.normalize(), vec3(0, 1, 0), eye.length(), 0);
  material.fragmentNode = vec4(
    visibilityAt(depth, float(1), absorb),
    visibilityAt(hit.hit, float(1), absorb),
    hit.weight,
    1,
  );
  const results = [];
  try {
    renderer.setRenderTarget(target);
    for (const [metres, rate] of [
      [0.1, 0.16],
      [0.9, 0.16],
      [1.25, 0.16],
      [1.5, 0.16],
      [2, 0.16],
      [0.9, 1.05],
    ] as const) {
      depth.value = metres;
      absorb.value = rate;
      object.position.y = -metres;
      renderer.render(scene, camera);
      const bytes = await renderer.readRenderTargetPixelsAsync(target, 32, 32, 1, 1);
      const pixel = new Uint8Array(bytes.buffer, bytes.byteOffset, 4);
      results.push({ metres, rate, bed: pixel[0], object: pixel[1], weight: pixel[2] });
    }
    return results;
  } finally {
    renderer.setRenderTarget(null);
    for (const item of [material, object.material, geometry, target, renderer]) item.dispose();
  }
}
