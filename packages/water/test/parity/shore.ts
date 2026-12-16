import { Water } from "cozywater/webgpu";
import * as T from "three/webgpu";

// Isolate the terrain draw. Aim at a point 0.6 m up a translated bank,
// where the crest reaches the camera ray and leaves a drying tide mark.
export async function shore() {
  const renderer = new T.WebGPURenderer();
  await renderer.init();
  const required = new URLSearchParams(location.search).get("gpu");
  const backend = renderer.backend as unknown as {
    isWebGPUBackend: boolean;
    device: { adapterInfo: { vendor: string } };
  };
  if (
    !backend.isWebGPUBackend ||
    (required && !new RegExp(required, "i").test(backend.device.adapterInfo.vendor))
  ) {
    renderer.dispose();
    throw Error("Expected native WebGPU adapter");
  }
  const camera = new T.PerspectiveCamera(45, 1, 0.08, 100);
  camera.position.set(0.6, 6, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0.6, 2, 0);
  const scene = new T.Scene();
  const geometry = new T.PlaneGeometry(10, 10).rotateX(-Math.PI / 2);
  const p = geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setY(i, p.getX(i) * 0.2);
  const map = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  map.needsUpdate = true;
  const sand = new T.MeshBasicNodeMaterial({ color: 0xe08042, map });
  const mesh = new T.Mesh(geometry, sand);
  mesh.position.y = 2;
  scene.add(mesh);
  const target = new T.RenderTarget(64, 64);
  const water = new Water({
    scene,
    camera,
    renderer,
    bounds: { size: 16 },
    level: 2,
    reflection: false,
    wake: false,
    environment: { bodyLight: new T.Color(1, 1, 1) },
    shore: {
      source: { heightmap: (x) => 2 + 0.2 * x },
      incidence: 0,
      variation: 0,
      waveBands: { period: 4 },
      swash: { height: 1, lace: false },
      ramp: { sheet: "#40e0ff" },
    },
  });
  async function pixel() {
    await new Promise(requestAnimationFrame);
    renderer.render(scene, camera);
    const bytes = await renderer.readRenderTargetPixelsAsync(target, 32, 32, 1, 1);
    return Array.from(new Uint8Array(bytes.buffer, bytes.byteOffset, 3));
  }
  try {
    await water.ready;
    renderer.setRenderTarget(target);
    const dry = await pixel();
    water.applyShore(sand);
    const frames = [];
    // Advance at fixed steps through the crest, retreat, drying and next crest.
    for (const steps of [28, 32, 10, 10, 10, 18]) {
      for (let i = 0; i < steps; i++) water.update(0.05);
      water.mesh.visible = false;
      frames.push(await pixel());
    }
    water.dispose();
    return { dry, frames, restored: await pixel() };
  } finally {
    renderer.setRenderTarget(null);
    for (const item of [water, geometry, map, sand, target, renderer]) item.dispose();
  }
}
