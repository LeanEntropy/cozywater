import { DataTexture, DataUtils, RedFormat, WebGLRenderer } from "three";
import { WebGPURenderer } from "three/webgpu";
import { WakeField as GLField } from "../../src/webgl2/wakeField.js";
import { WakeField as GPUField } from "../../src/tsl/wakeField.js";

// Compare signed slopes and intensity before lighting or foam thresholding.
export async function wakes() {
  const gpu = new WebGPURenderer();
  await gpu.init();
  const required = new URLSearchParams(location.search).get("gpu");
  const backend = gpu.backend as unknown as {
    isWebGPUBackend?: boolean;
    device: { adapterInfo: { vendor: string } };
  };
  if (
    !backend.isWebGPUBackend ||
    (required && !new RegExp(required, "i").test(backend.device.adapterInfo.vendor))
  ) {
    gpu.dispose();
    throw Error("Unexpected WebGPU device");
  }
  const gl = new WebGLRenderer();
  const mask = new DataTexture(
    new Uint8Array([255, 255, 255, 255, 255, 25, 30, 255, 255, 20, 24, 255, 255, 255, 255, 255]),
    4,
    4,
    RedFormat,
  );
  mask.needsUpdate = true;
  const a = new GLField(mask, 32, 128),
    b = new GPUField(mask, 128, 32);
  const results = [];
  try {
    const body = {
      x: 3,
      z: -5,
      dirX: 0,
      dirZ: 1,
      strength: 1,
      speed: 1.5,
      halfWidth: 0.6,
      halfLength: 1.2,
    };
    for (const [name, size] of [
      ["contacts", 128],
      ["turn", 384],
      ["clear", 256],
    ] as const) {
      for (const field of [a, b]) {
        field.target.setSize(size, size);
        if (name === "contacts") {
          field.splash.set(5, 3, 0.7);
          field.setSources([
            { ...body, footprint: "circle" },
            { ...body, footprint: "circle", x: 0, z: 1, halfWidth: 0.17 },
            { ...body, footprint: "box", x: -4, z: -3 },
          ]);
        } else if (name === "turn") {
          field.splash.set(0, 0, 0);
          field.pose.set(0.8, 0.6, 0.5, 4);
          for (let step = 0; step <= 40; step++) {
            const angle = step * 0.04;
            field.setSources(
              [
                {
                  ...body,
                  id: "hull",
                  reserved: true,
                  footprint: "texture",
                  speed: 3.2,
                  x: 8 * Math.cos(angle) - 4,
                  z: 8 * Math.sin(angle) - 5,
                  dirX: -Math.sin(angle),
                  dirZ: Math.cos(angle),
                },
              ],
              0.1,
            );
          }
          if (field.trailCount < 6) throw Error("Missing curved trail");
        } else field.setSources([]);
      }
      a.render(gl, 0.34, -0.71, 4);
      b.render(gpu, 0.34, -0.71, 4);
      const ref = new Uint16Array(size * size * 4);
      gl.readRenderTargetPixels(a.target, 0, 0, size, size, ref);
      const raw = await gpu.readRenderTargetPixelsAsync(b.target, 0, 0, size, size);
      const data = new Uint16Array(raw.buffer, raw.byteOffset, ref.length);
      let peak = 0,
        max = 0,
        sum = 0;
      for (let i = 0; i < ref.length; i++) {
        if (i % 4 === 3) continue;
        const expected = DataUtils.fromHalfFloat(ref[i]!);
        const diff = Math.abs(expected - DataUtils.fromHalfFloat(data[i]!));
        peak = Math.max(peak, expected);
        max = Math.max(max, diff);
        sum += diff;
      }
      results.push({ name, size, peak, max, mean: sum / (size * size * 3) });
    }
    return results;
  } finally {
    for (const item of [a, b, mask, gl, gpu]) item.dispose();
  }
}
