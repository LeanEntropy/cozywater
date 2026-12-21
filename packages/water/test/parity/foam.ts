import { Water as GLWater } from "cozywater";
import { Water as GPUWater } from "cozywater/webgpu";
import * as T from "three";
import { type StorageTexture, WebGPURenderer } from "three/webgpu";

// Two seconds of surf on a straight beach: the carried foam maps of both renderers, texel by texel.
export async function foam() {
  const gpu = new WebGPURenderer();
  await gpu.init();
  const backend = gpu.backend as unknown as {
    isWebGPUBackend?: boolean;
    device: GPUDevice;
    get(texture: StorageTexture): { texture: GPUTexture };
  };
  if (!backend.isWebGPUBackend) throw Error("Expected native WebGPU adapter");
  const gl = new T.WebGLRenderer();
  const options = () => ({
    scene: new T.Scene(),
    camera: new T.PerspectiveCamera(50, 1, 0.1, 100),
    bounds: { size: 48 },
    preset: "sea" as const,
    reflection: false as const,
    wake: false as const,
    shore: { source: { heightmap: (x: number, z: number) => -0.08 * (x + 0.1 * z) } },
  });
  const a = new GLWater({ ...options(), renderer: gl });
  const b = new GPUWater({ ...options(), renderer: gpu });
  try {
    await Promise.all([a.ready, b.ready]);
    for (let i = 0; i < 120; i++) for (const water of [a, b]) water.update(1 / 60);
    const left = (a as unknown as { foamMap: { read: T.WebGLRenderTarget } }).foamMap.read;
    const right = (b as unknown as { foamMap: { read: StorageTexture } }).foamMap.read;
    const n = left.width;
    const ref = new Uint16Array(n * n * 4);
    gl.readRenderTargetPixels(left, 0, 0, n, n, ref);
    const pitch = 256 * Math.ceil((n * 8) / 256);
    // COPY_DST | MAP_READ
    const buffer = backend.device.createBuffer({ size: pitch * n, usage: 8 | 1 });
    const encoder = backend.device.createCommandEncoder();
    encoder.copyTextureToBuffer(
      { texture: backend.get(right).texture },
      { buffer, bytesPerRow: pitch },
      [n, n],
    );
    backend.device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(1);
    const data = new Uint16Array(buffer.getMappedRange().slice(0));
    buffer.destroy();
    const peak = [0, 0, 0, 0],
      mean = [0, 0, 0, 0];
    let far = 0;
    for (let i = 0; i < ref.length; i++) {
      const c = i % 4;
      const row = Math.floor(i / (n * 4));
      const x = T.DataUtils.fromHalfFloat(ref[i] ?? 0);
      const y = T.DataUtils.fromHalfFloat(data[row * (pitch / 2) + (i % (n * 4))] ?? 0);
      peak[c] = Math.max(peak[c] ?? 0, Math.abs(x));
      mean[c] = (mean[c] ?? 0) + Math.abs(x - y) / (n * n);
      if (Math.abs(x - y) > 0.05) far++;
    }
    return { n, peak, mean, far: far / ref.length };
  } finally {
    for (const item of [a, b, gl, gpu]) item.dispose();
  }
}
