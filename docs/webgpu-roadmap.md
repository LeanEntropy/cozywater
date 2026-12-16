# WebGPU preview for 0.2.0

The development build provides a separate `cozywater/webgpu` entry for three.js r187. The published 0.1.0 release and the default `cozywater` entry use WebGL2. Keep the default entry for production while visual parity is being tested.

## Run a demo

Run `npm run build` and `npm run dev` in the workspace. Open the pond, lake or river and choose **Try WebGPU (preview)**. You can also append `?renderer=webgpu`. The page reloads to switch the canvas context. A notice identifies WebGL2 fallback if initialization fails or three.js selects its compatibility backend.

For camera comparisons use `?probe&fixed&clean&hour=11` on each demo, then append `&renderer=webgpu`. Repeat with `hour=17.5`. Both lighting setups start from the same camera and run forty steps of 0.05 seconds before pausing. The demo uses two fixed lighting presets.

## Use the preview

```ts
import * as THREE from "three/webgpu";
import { Water, Floater } from "cozywater/webgpu";

const renderer = new THREE.WebGPURenderer();
await renderer.init();
if (!("isWebGPUBackend" in renderer.backend && renderer.backend.isWebGPUBackend)) {
  throw new Error("This example requires a native WebGPU adapter");
}
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(43, innerWidth / innerHeight, 0.08, 320);
camera.position.set(3, 5, 8);
camera.lookAt(0, 0, 0);
const water = new Water({ renderer, scene, camera, bounds: { size: 128 }, preset: "pond" });
await water.ready;
const floater = new Floater(water, { radius: 0.5, tilt: 1, ease: 0.22 });
let previous = performance.now();
renderer.setAnimationLoop((now) => {
  water.update(Math.max(0, (now - previous) / 1000));
  previous = now;
  floater.update({ x: 0, z: 0 }, 0);
  renderer.render(scene, camera);
});
```

Call `water.dispose()` when removing the surface. The host owns the renderer. Use a standard perspective camera and render opaque depth-writing objects before the water mesh. The surface samples the linear scene colour and depth for submerged objects. Objects and the painted bed use one visibility function. Custom depth encodings and transparent objects are outside this preview.

## What is shared

Both entries use the same presets, transitions, current, shore distance worker, queries, buoyancy and wake source history. The WebGPU surface uses TSL nodes. It reads the scene lights and fog each update. You can supply an environment through `setLighting` or restore automatic lighting with `setEnvironment("auto")`.

The preview uses an analytic sky. Planar reflection, wake field rendering, terrain run-up, rain and full tier tuning remain open. Registering a wake source updates its simulation history only. The WebGL2 shader injection hooks do not work on node materials.

## Verification

After building, run `npm test`, `npm run parity`, `npm run smoke` and `npm run smoke -- --webgpu`. Local visual checks target windowed Chrome on an NVIDIA T1200. CI checks for a native adapter and reports a skip with visible fallback when the runner lacks one. CI smoke is not a benchmark. WebGPU startup and timestamp measurements are pending. The [existing measurements](demo-performance.md) cover WebGL2.
