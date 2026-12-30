import { DataTexture, DataUtils, RGBAFormat, WebGLRenderer } from "three";
import { WebGPURenderer } from "three/webgpu";
import { LevelGround } from "../../src/bake/ground.js";
import { LiveMapCPU, levelKey, MovingLevel } from "../../src/core/movingLevel.js";
import { WaterMapCPU } from "../../src/core/waterMap.js";
import { LevelMaps as LevelMapsGPU } from "../../src/tsl/levelMaps.js";
import { LevelMaps } from "../../src/webgl2/levelMaps.js";

const N = 64;
const rect = { x0: 0, z0: 0, sizeX: N, sizeZ: N };

/** The live maps the shaders read against the CPU queries (m), while the water rises past several
 * baked levels. It starts at rest on a single one. */
export async function level(webgpu: boolean) {
  const heights = Float32Array.from({ length: N * N }, (_, i) => {
    const x = i % N;
    return 0.1 * (x - 30) + 0.4 * Math.sin(Math.floor(i / N) * 0.3);
  });
  const ground = new LevelGround(heights, N, 1);
  const base = new DataTexture(new Uint8Array(4 * N * N).fill(128), N, N, RGBAFormat);
  base.needsUpdate = true;
  const moving = new MovingLevel(0, rect);
  moving.hold();
  moving.adopt(ground, [levelKey(0, await ground.bake(0), N)]);
  const cpu = new LiveMapCPU(WaterMapCPU.fromTexture(base, rect, 8), moving);
  const surface = { tMap: { value: null }, tShore: { value: null } };
  const gl = new WebGLRenderer(),
    gpu = new WebGPURenderer();
  if (webgpu) await gpu.init();
  const maps = new LevelMaps(surface, moving),
    native = new LevelMapsGPU(moving);
  let last: ReturnType<LevelMapsGPU["update"]>;
  async function read(i: number) {
    if (!webgpu) {
      const target = (
        maps as unknown as { target: Parameters<typeof gl.readRenderTargetPixels>[0] }
      ).target;
      const data = new Uint16Array(4 * N * N);
      gl.readRenderTargetPixels(target, 0, 0, N, N, data, undefined, i);
      return data;
    }
    const { backend } = gpu as unknown as {
      backend: {
        copyTextureToBuffer(...args: [unknown, ...number[]]): Promise<{ buffer: ArrayBuffer }>;
      };
    };
    const raw = await backend.copyTextureToBuffer(i ? last?.shore : last?.depth, 0, 0, N, N, 0);
    return new Uint16Array(raw.buffer);
  }
  const results: { level: number; blend: number; depth: number; shore: number }[] = [];
  void moving.go(0, 0);
  moving.advance(0);
  for (let frame = 0; frame < 60; frame++) {
    if (frame === 1) void moving.go(0.33, 0.8);
    if (frame) moving.advance(1 / 50);
    if (webgpu) last = native.update(gpu, base) ?? last;
    else maps.update(gl, base);
    // Lets a bake arrive.
    await new Promise((next) => setTimeout(next));
    if (frame % 7) continue;
    const [deep, shore] = [await read(0), await read(1)];
    const row = deep.length / N;
    let a = 0,
      b = 0;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = j * row + 4 * i;
        const d = 8 * cpu.raw(i + 0.5, j + 0.5, [0, 0, 0, 0])[0];
        const s = moving.shoreAt(i + 0.5, j + 0.5, 0) ?? Number.NaN;
        a = Math.max(a, Math.abs(8 * DataUtils.fromHalfFloat(deep[k] ?? 0) - d));
        b = Math.max(b, Math.abs(32 * DataUtils.fromHalfFloat(shore[k] ?? 0) - 4 - s));
      }
    results.push({ level: moving.level, blend: moving.blend, depth: a, shore: b });
  }
  maps.dispose();
  native.dispose();
  moving.dispose();
  gl.dispose();
  gpu.dispose();
  return results;
}
