# Using WebGPU in CozyWater

Import from `cozywater/webgpu` to draw the water with three.js' `WebGPURenderer`. The default `cozywater` entry uses WebGL2. Both have the same features and settings. The examples are tested in Chrome, and since 0.4.4 they also run in Firefox 162 on Windows with WebGPU switched on.

## Run a demo

Run `npm run build` and `npm run dev` in the workspace. Open the pond, lake or river and choose **Use WebGPU**. You can also append `?renderer=webgpu`. The page reloads to switch the canvas context. A notice identifies WebGL2 fallback if initialization fails or three.js selects its compatibility backend.

For camera comparisons use `?probe&fixed&clean&hour=11` on each demo, then append `&renderer=webgpu`. Repeat with `hour=17.5`. Both lighting setups start from the same camera and run forty steps of 0.05 seconds before pausing. The demo uses two fixed lighting presets.

For a repeatable comparison on the T1200 run `npm run smoke -- --compare --out=examples/dist/comparison` after building. It writes a PNG pair for every compared scene and hour, with WebGL2 on the left and WebGPU on the right. The JSON file reports mean absolute RGB error on a 0 to 255 scale and the percentage of pixels where any channel differs by more than eight levels. The script also checks that both backends return identical CPU samples and wake history counts. For each hour, the command also saves six WebGPU frames named `runup-medium-<hour>-<index>.png` at 0.6 second intervals from 2 to 5 seconds. Copy the results elsewhere before rebuilding the demos.

## Create a surface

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
  const dt = Math.max(0, (now - previous) / 1000);
  previous = now;
  water.update(dt);
  floater.update({ x: 0, z: 0 }, 0, dt);
  renderer.render(scene, camera);
});
```

Call `water.dispose()` when removing the surface. The host owns the renderer. Use a standard perspective camera and render opaque depth-writing objects before the water mesh. The surface samples the linear scene colour and depth for submerged objects. Objects and the painted bed use one visibility function. Custom depth encodings and transparent objects are outside this transmission pass.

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

The first reserved source in the field keeps a path for curved bow waves and stern wash. Use a circular footprint for a rock. For a textured hull, supply a footprint texture and its positive width in metres as `span`. The host owns the texture. The field follows the textured hull or defaults to the camera. When teleporting, the tracker clears the old path. `foamTrail` adds white foam behind a fast boat, described in [concepts](concepts.md#foam-trail-of-a-fast-boat).

The default field covers a 64 m square. Set `wake: { window: 32, maxSources: 4 }` in the constructor for a smaller area or source budget. Low, Medium and High use 128, 256 and 384 texels per side respectively. The TSL pass writes signed slopes and foam intensity to a half-float render target. These visual disturbances leave CPU heights, flow and buoyancy unchanged. Set `wake: false` to skip the pass.

## Shore run-up

Use `water.applyShore(sand)` on an opaque `MeshStandardNodeMaterial` for the lake or river bank. The TSL hook shares wave timing with the water, refracts a mapped surface and leaves broken foam and damp sand as the water retreats. See [Making a bank that gets wet](shore.md#webgpu-terrain) for setup and material ownership.

## Quality and rain

Pass `quality: "medium"` to the constructor or call `await water.setQuality("low")` at runtime. The host controls the drawing buffer. The demos set the pixel ratio to `tiers[tier].scale` and resize the renderer when changing tiers. Low reduces mirror and wake resolution, shortens shore run-up and skips scatter and bed caustics. Both backends compute swell normals per vertex on Low and per fragment on Medium and High. Use the shore hook above for node materials. WebGL2 shader injection requires GLSL materials.

Set `water.look.rain = 1` after loading a preset to add rain rings, or use zero for a dry surface. Two overlapping grids perturb the normal and increase roughness. Rings fade between 35 and 70 metres from the camera. Rain leaves buoyancy and CPU queries unchanged.

Append `&rain` to the fixed demo URL to inspect the effect. To record it, run `npm run smoke -- --compare --rain --out=examples/dist/rain`. Use separate output directories for dry runs and for `--tier=low` or `--tier=high` comparisons.

## Interactive water near the player (planned for 0.3.0)

A small WebGPU compute simulation around the player will add interactive ripples, splashes and bow waves. Its edges will blend into the analytic surface. Version 0.2.0 uses the wake render target described above.

## Verification

After building, run `npm test`, `npm run parity`, `npm run smoke` and `npm run smoke -- --webgpu`. On a native WebGPU device, `npm run parity -- --webgpu` also checks opaque geometry against the bed at matched depths and compares the raw wake textures for contacts, a curved trail and source removal. Local visual checks target windowed Chrome on an NVIDIA T1200. CI checks for a native adapter and reports a skip with visible fallback when the runner lacks one. CI smoke is not a benchmark. For the paired T1200 runs, see [startup, frame cadence and per-pass GPU time](demo-performance.md#webgpu-and-webgl2-demo-comparison-for-020).

### T1200 comparisons

Each cell gives mean absolute RGB error in levels out of 255 at 11:00 / 17:30. The comparison includes the entire frame, including land. The first three rows use dry weather.

| Tier | Pond | Lake shore | River | Largest share of pixels over eight levels in any channel |
|---|---:|---:|---:|---:|
| Low | 0.089 / 0.088 | 0.075 / 0.067 | 0.104 / 0.083 | 0.276% |
| Medium | 0.054 / 0.055 | 0.054 / 0.043 | 0.092 / 0.075 | 0.131% |
| High | 0.041 / 0.041 | 0.139 / 0.114 | 0.068 / 0.059 | 0.631% |
| Medium with rain | 0.134 / 0.137 | 0.088 / 0.079 | 0.090 / 0.071 | 0.160% |

All 2,400 paired CPU probes matched. The rain check also turns rain off while the pond is paused. At 11:00 the mean change was 5.260 levels on WebGL2 and 5.261 on WebGPU. At 17:30 it was 4.566 and 4.567 respectively.

The first dry Medium run matched all six WebGL2 baseline images exactly. In the repeat, 55 pixels in the golden-hour lake image and 121 in the daylight river differed by one level. The other four matched. All six WebGPU images repeated exactly. The [performance measurements](demo-performance.md#webgpu-and-webgl2-demo-comparison-for-020) include the final WebGPU shader with rain set to zero.
