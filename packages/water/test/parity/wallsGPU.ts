import { Fn, screenCoordinate, uniform, vec4 } from "three/tsl";
import { FloatType, NodeMaterial, QuadMesh, RenderTarget, WebGPURenderer } from "three/webgpu";
import { wallNodes } from "../../src/tsl/walls";
import { cyclesAt, meetWalls, parityCases, parityWalls, WALL_SPAN, wallErrors } from "./walls";

/** The WebGPU twin of walls(): the TSL nodes against the height query. */
export async function wallsGPU() {
  const renderer = new WebGPURenderer();
  await renderer.init();
  if (!("isWebGPUBackend" in renderer.backend)) throw Error("Expected native WebGPU adapter");
  const n = 128;
  const clock = uniform(0);
  const wind = uniform(0);
  const swell = uniform(0);
  const nodes = wallNodes(parityWalls, clock);
  const material = new NodeMaterial();
  material.fragmentNode = Fn(() => {
    const p = screenCoordinate.xy.div(n).sub(0.5).mul(WALL_SPAN).toVar();
    const { back, lapping } = nodes.waves(p, uniform(5), wind, swell, uniform(0));
    return vec4(back.xyz.add(lapping), 1);
  })();
  const target = new RenderTarget(n, n, { type: FloatType, depthBuffer: false });
  const quad = new QuadMesh(material);
  const results = [];
  for (const { name, amp, swell: high, sea, times } of parityCases)
    for (const t of times) {
      meetWalls(sea);
      clock.value = t;
      wind.value = amp;
      swell.value = high;
      nodes.update(t, 30, cyclesAt(t));
      renderer.setRenderTarget(target);
      quad.render(renderer);
      const raw = await renderer.readRenderTargetPixelsAsync(target, 0, 0, n, n);
      const pixels = new Float32Array(raw.buffer, raw.byteOffset, n * n * 4);
      results.push({ name, t, ...wallErrors(pixels, n, t, amp, high) });
    }
  material.dispose();
  target.dispose();
  renderer.dispose();
  return results;
}
