import assert from "node:assert/strict";
import { Mesh, PerspectiveCamera, PlaneGeometry, Scene } from "three";
import { MeshStandardNodeMaterial, WebGPURenderer } from "three/webgpu";
import { afterAll, beforeAll, test, vi } from "vitest";
import { Water } from "../src/webgpu.ts";

// Firefox does not evaluate smoothstep( 0.0, 0.06, -1.0 ) while it compiles and rejects the
// whole shader ("Abstract types may only appear in constant expressions"). Chrome accepts it.
const number = String.raw`\s*-?[\d.]+(?:e[+-]?\d+)?\s*`;
const literalCall = new RegExp(String.raw`\b([a-z]\w*)\(${number}(?:,${number})*\)`, "gi");
const literalCalls = (code) =>
  [...code.matchAll(literalCall)]
    .filter(([, name]) => !/^(location|binding|group|workgroup_size|[fiu]32)$/.test(name))
    .map(([call]) => call);

beforeAll(() => {
  // Only the painted bed needs a browser. No pixels are read.
  const context = new Proxy(
    { createRadialGradient: () => ({ addColorStop() {} }) },
    { get: (target, key) => target[key] ?? (() => {}) },
  );
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return context;
      }
    },
  );
});
afterAll(() => vi.unstubAllGlobals());

// Three writes the WGSL without a GPU. The renderer never starts.
function fragment(material, scene, camera) {
  const canvas = { addEventListener() {}, setAttribute() {}, style: {}, width: 4, height: 4 };
  const renderer = new WebGPURenderer({ canvas });
  renderer.hasFeature = () => false;
  renderer._bindings = undefined;
  renderer.backend.utils.getTextureSampleData = () => ({ primarySamples: 1, isMSAA: false });
  const builder = renderer.backend.createNodeBuilder(
    new Mesh(new PlaneGeometry(), material),
    renderer,
  );
  Object.assign(builder, { scene, camera, material });
  builder.context.material = material;
  builder.build();
  return builder.fragmentShader;
}

test("the check finds calls with nothing but numbers", () => {
  assert.deepEqual(literalCalls("a * smoothstep( 0.0, 0.06, -1.0 ) + smoothstep( 0.0, 1e-4, b )"), [
    "smoothstep( 0.0, 0.06, -1.0 )",
  ]);
  assert.deepEqual(literalCalls("@location( 0 ) x : vec3<f32>( 1.0, 0.0, 0.0 )"), []);
});

for (const quality of ["low", "medium", "high", "ultra"])
  test(`${quality} shore shaders never call a function with numbers only`, async () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(50, 2);
    const water = new Water({
      scene,
      camera,
      renderer: {},
      bounds: { size: 12 },
      preset: "lake",
      quality,
      shore: { source: { heightmap: (x) => x } },
    });
    await water.ready;
    const bank = new MeshStandardNodeMaterial();
    water.applyShore(bank);
    for (const [name, material] of Object.entries({ bank, water: water.mesh.material })) {
      const code = fragment(material, scene, camera);
      assert.match(code, /smoothstep\(/, name);
      assert.deepEqual(literalCalls(code), [], name);
    }
    water.dispose();
    bank.dispose();
  });
