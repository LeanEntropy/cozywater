# WebGPU preview for 0.2.0

The development build provides a separate `cozywater/webgpu` entry for three.js r187. The published 0.1.0 release and the default `cozywater` entry use WebGL2. Keep the default entry for production while visual parity is being tested.

## Run a demo

Run `npm run build` and `npm run dev` in the workspace. Open the pond, lake or river and choose **Try WebGPU (preview)**. You can also append `?renderer=webgpu`. The page reloads to switch the canvas context. A notice identifies WebGL2 fallback if initialization fails or three.js selects its compatibility backend.

For camera comparisons use `?probe&fixed&clean&hour=11` on each demo, then append `&renderer=webgpu`. Repeat with `hour=17.5`. Both lighting setups start from the same camera and run forty steps of 0.05 seconds before pausing. The demo uses two fixed lighting presets.

For a repeatable comparison on the T1200 run `npm run smoke -- --compare --out=examples/dist/comparison` after building. It writes six PNG pairs with WebGL2 on the left and WebGPU on the right. The JSON file reports mean absolute RGB error on a 0 to 255 scale and the percentage of pixels where any channel differs by more than eight levels. The script also checks that both backends return identical CPU samples and wake history counts. For each hour, the command also saves six WebGPU frames named `runup-medium-<hour>-<index>.png` at 0.6 second intervals from 2 to 5 seconds. Copy the results elsewhere before rebuilding the demos.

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

## Planar reflections

Call `water.update(dt)` after moving the camera and objects and before the main render. The mirror uses layer 0 by default. Its half-float target is 384 pixels wide on Low, 640 on Medium and 1280 on High. The image follows the camera aspect ratio. Surface normals stretch the reflection along the view direction. Roughness and wind patches increase the mip bias.

Pass `reflection: { layers: [1], detailLayer: 2, scale: 0.5 }` to mirror layer 1 at half the drawing buffer width and include layer 2 when the quality setting enables detail. Enable the relevant layers on the lights too. The mirror clips geometry below the configured water level. The camera must be above the water. Use `reflection: false` for the analytic sky and no extra scene draw.

## Wakes

Register a moving object once. Set its transform before each water update. The tracker measures velocity relative to the current, so even a stationary rock can leave a downstream streak.

```ts
const wake = water.addWakeSource({
  object: log,
  footprint: "box",
  halfLength: 1.3,
  radius: 0.31,
  reserved: true,
});
// When the log leaves the scene
wake.remove();
```

The first reserved source in the field keeps a path for curved bow waves and stern wash. Use a circular footprint for a rock. For a textured hull, supply a footprint texture and its positive width in metres as `span`. The host owns the texture. The field follows the textured hull or defaults to the camera. When teleporting, the tracker clears the old path.

The default field covers a 64 m square. Set `wake: { window: 32, maxSources: 4 }` in the constructor for a smaller area or source budget. Low, Medium and High use 128, 256 and 384 texels per side respectively. The TSL pass writes signed slopes and foam intensity to a half-float render target. These visual disturbances leave CPU heights, flow and buoyancy unchanged. Set `wake: false` to skip the pass.

## Shore run-up

Use `water.applyShore(sand)` on an opaque `MeshStandardNodeMaterial` for the lake or river bank. The TSL hook shares wave timing with the water, refracts a mapped surface and leaves broken foam and damp sand as the water retreats. See [Making a bank that gets wet](shore.md#webgpu-terrain) for setup and material ownership.

## Preview limits

Rain and full tier tuning remain open. The WebGL2 shader injection hooks do not work on node materials.

## Interactive water near the player (planned for 0.3.0)

A small WebGPU compute simulation around the player will add interactive ripples, splashes and bow waves. Its edges will blend into the analytic surface. The 0.2.0 preview uses the wake render target described above.

## Verification

After building, run `npm test`, `npm run parity`, `npm run smoke` and `npm run smoke -- --webgpu`. On a native WebGPU device, `npm run parity -- --webgpu` also checks opaque geometry against the bed at matched depths and compares the raw wake textures for contacts, a curved trail and source removal. Local visual checks target windowed Chrome on an NVIDIA T1200. CI checks for a native adapter and reports a skip with visible fallback when the runner lacks one. CI smoke is not a benchmark. For the paired T1200 runs, see [startup, frame cadence and per-pass GPU time](demo-performance.md#webgpu-and-webgl2-demo-comparison-for-020).

At Medium on the T1200, the mean absolute RGB differences in levels out of 255 were as follows. The comparison uses the full frame, including non-water pixels.

| Demo | 11:00 | 17:30 |
|---|---:|---:|
| Pond | 0.106 | 0.120 |
| Lake shore | 0.129 | 0.131 |
| River | 0.095 | 0.081 |

All 600 CPU probes matched. Repeating the six comparisons produced identical WebGPU images. The WebGL2 daylight lake and river captures differed from the earlier baseline by one level in 81 and 130 pixels respectively. The other four WebGL2 images matched exactly. In a second run the lake matched and the two river views differed from baseline by one level in 130 and 100 pixels. All six WebGPU images matched the first run again.
