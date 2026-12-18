# Interactive water (0.3.0)

Both `cozywater` (WebGL2) and `cozywater/webgpu` (native WebGPU) support an optional local wave simulation. Initialize the WebGPU renderer before use.

```ts
const post = water.addObstacle({ x: 2, z: -1, radius: 0.35 });
if (water.enableInteractive({ size: 30, follow: () => swimmer.position })) {
  const body = { position: () => swimmer.position, radius: 0.4, strength: 0.08 };
  water.addDisturber(body);
  water.splash(swimmer.position, 0.18, 0.45);
  // Keep calling water.update(dtSeconds) before drawing the scene.
  // When leaving the water, call water.removeDisturber(body).
}
// Use post.remove() to remove both its foam and collision footprint.
// Call water.disableInteractive() to free both simulation targets.
```

Positions are world X/Z in metres. Follow and body callbacks may return live Vector3s. A moving disc adds the difference between two smooth displacement profiles. A stationary disc stops injecting waves. The default strength is 0.08 m. Strengths are signed metres within ±1 and radii must be positive and at most 100 m. Splash returns false if disabled or if 16 splashes already await the next tick. Up to 16 moving discs are supported. Registration returns a removal handle. Enable again to reset the patch and clear all moving discs and queued impulses.

Each splash emits a first displacement, then two smaller returning crests at 12 and 24 ticks. The last 16 impacts retain their rebounds. Moving bodies and fresh splashes take priority when the source buffer fills. A small amount of height diffusion damps short waves faster, so wave fronts broaden as they spread. Both renderers amplify gentle slopes and limit strong ones before calculating reflection, refraction and glitter. Only steep raised crests contribute to the wake foam.

The solver uses the primary shore SDF and the first 16 registered obstacles intersecting the patch circle in registration order. A mesh obstacle uses its bounding sphere. Solids return the neighbouring water height at their boundary, which reflects incoming waves. Overlapping bodies at distinct levels do not have independent simulations.

## Timing, costs and limits

- At enable time Medium selects 192², High and Ultra select 256². Low returns false unless an explicit resolution is supplied. Pass an even resolution from 16 through 512 and a size from 1 to 1000 m. Re-enable after a tier change to select the new resolution.
- Each tick uses one WebGL2 draw at patch resolution or one WebGPU TSL compute dispatch with one invocation per cell. Two RGBA16F targets cost 576 KiB on Medium and 1 MiB on High. WebGL2 requires half-float colour attachments. Native WebGPU uses a pair of storage textures. The surface samples displacement in the vertex stage and cached gradients in the fragment stage.
- The fixed 60 Hz damped wave solver advances at most eight steps per update, dropping excess elapsed time after a long pause. Speed is 4 m/s or slower on fine grids to keep the squared Courant number at or below 0.45. Heights are bounded at ±0.45 m. Scrolling copies whole texels by integer lookup and zeroes uncovered cells.
- The analytic surface remains active everywhere. Between 34% and 49% of the width from the centre, the patch fades out radially and the existing wake fades in. Register near-field bodies as disturbers as well as wake sources to keep their far trails. Surface gradients lag height by one tick. By default CPU queries remain analytic and there is no patch readback.

## Custom WebGL2 render loops

Hosts that already manage the map, lights and reflection through `WaterRenderer` can call `configureInteractive(renderer, tier, options)` before compiling the water material. After updating body poses, call `updateInteractive(renderer, dtSeconds)` once before rendering the surface. This uses the same disc, splash and disable methods as `Water`. Pass elapsed simulation seconds, including zero while paused. The solver restores the previous render target and supports reversed depth. The higher-level `Water.update` already advances the simulation.

## Optional buoyancy

Pass `buoyancy: true` to `enableInteractive` to include recent ripple heights in `sample`, `heightAt`, `normalAt` and existing `Floater` probes. Depth and current are unchanged. The readback covers a 4 m square around the follow point (16 to 128 texels a side, by cell size): room for the probes of a small boat. Probes outside it read the analytic surface alone.

Each update with new simulation data can request one 16 by 16 RGBA16F copy around the snapped centre (2 KiB, 2.5 m across at Medium). WebGL2 uses a pixel pack buffer and polls a fence with zero timeout on animation frames. WebGPU maps a 4 KiB staging buffer asynchronously due to row padding. Only one transfer per patch may be pending. Updates and queries never await it.

Samples interpolate in world space and fade across the outer two cells. After two simulation ticks the weight decreases to zero by tick six. Missing, failed or expired reads leave the analytic height intact. Disabling or replacing a patch discards its samples. Large hull probes outside this window see only the analytic surface. The delayed signal is suitable for visual bobbing.

## Duckling Cove

Run `npm run dev` and open `/demos/wade/` on the local server. Move with WASD or the arrow keys. Walk down the sand into the water and click beside the rope post to send a ring around it. Drag to orbit and scroll to zoom. A log raft circles past the cove. Two moving discs along its bow drive the near field. Switch ripples off to see the analytic surface and conventional wake alone.

Use the controls to compare 11:00 with golden hour and WebGL2 with native WebGPU. Switching lighting or renderer reloads the scene. Changing quality resets ripples to the tier default. Low starts off and uses 128² if explicitly enabled.

After building, run `node tools/wade.mjs <output-directory>` on the T1200 with port 4801 free. The tool times ten seconds of live play on each backend, checks the toggles and captures six fixed-step frames per sequence. Wading and bow wave share a take at 250 ms intervals with a matching disabled take. Splash and post frames start 50 ms after the click and advance by 150 ms. The `openPost` control omits obstacle registration while retaining the visible post, so its contact foam also changes. Compare moving arcs away from the post to distinguish reflection from contact foam.

## Hardware check

After building, run `node tools/interactive-smoke.mjs <output-directory>` on the T1200 in windowed Chrome. Append `--webgpu` and use a different output directory to check native compute. This diagnostic uses full-grid test reads and checks a small live Floater against the four central texels before disabling during an outstanding read. It records six frames at a fixed analytic time, checks patch-off image equality, compares reflected pressure with the obstacle removed, and samples the field every 600 ticks during 36,000 consecutive splash updates. The ten minutes are simulation time. It also compares the central heights after scrolling seven cells on X and minus four on Z with a stationary control.

Use `--analytic-buoyancy` to time the solver without readback, as in CozyRaft. The CPU probe check still runs before timing. By default the final ten seconds enable buoyancy and measure one Medium tick per frame on a 192 by 192 grid with one moving body and periodic splashes. The test draws a 960 by 540 surface with reflections and far wakes disabled. The solver query excludes surface rendering. WebGPU waits for the timestamp results during this diagnostic. Hardware timings vary and the WebGPU timer is quantized.

Earlier baseline with buoyancy off

| T1200 backend | Timer | Solver p50 / p95 ms | Frame p50 / p95 ms |
| --- | --- | --- | --- |
| WebGL2 | EXT_disjoint_timer_query_webgl2 | 0.129 / 0.142 | 17.7 / 18.5 |
| WebGPU | timestamp-query (compute) | 0.131 / 0.131 | 17.7 / 18.5 |

With buoyancy enabled both probes rose 0.2207 m after a 0.24 m splash. Medium WebGL2 frame p50/p95 was 17.6/18.3 ms. The WebGL2 query around the solver and copy submission measured 0.126/3.389 ms, with large outliers. WebGPU frame p50/p95 was 17.6/18.4 ms and compute alone measured 0.131/0.131 ms. The compute timestamp excludes the transfer. Leave buoyancy off when budgeting for the base solver.

In this scene both backends reproduced their own pre-interaction image after disabling the patch. Both measured a 1.67 cm upstream height difference with the post enabled.

## Duckling Cove GPU cost

Run `node tools/wade.mjs <output-directory> --bench` after building. Each row compares separate ten-second runs with a moving raft, stationary duck, shore and post obstacles, planar reflections, and far wake. Buoyancy readback was disabled. Low uses a manual 128 by 128 override for the on column. Chrome ran in a 1920 by 1080 window on an NVIDIA T1200 Laptop GPU.

| Backend | Tier and render size | Water off p50/p95 ms | Water on p50/p95 ms | Solver on p50/p95 ms | Frame p95 off/on ms |
| --- | --- | --- | --- | --- | --- |
| WebGL2 | Low 1180x575 | 2.678/4.418 | 3.749/6.138 | 0.094/0.979 | 18.4/18.4 |
| WebGL2 | Medium 1789x873 | 2.062/4.396 | 2.311/6.231 | 0.041/0.752 | 18.4/18.4 |
| WebGL2 | High 2380x1161 | 3.829/4.868 | 3.885/5.848 | 0.079/0.848 | 18.4/18.4 |
| WebGPU | Low 1180x575 | 1.638/2.228 | 1.245/2.294 | 0.000/0.066 | 18.5/18.4 |
| WebGPU | Medium 1789x873 | 1.901/3.080 | 2.163/3.146 | 0.000/0.066 | 18.4/18.4 |
| WebGPU | High 2380x1161 | 2.556/2.687 | 2.359/2.621 | 0.000/0.066 | 18.5/18.4 |

Off/on refers to the interactive patch. Each water total sums reflection, wake, solver and surface within each frame before taking percentiles. WebGL2 uses EXT_disjoint_timer_query_webgl2 including the opaque blit. WebGPU uses timestamp-query around render and compute passes, excluding copies between passes. Compute timestamps are quantized in roughly 0.066 ms increments. A zero median can hide short dispatches.

Repeating Medium in reverse order gave WebGL2 off/on medians of 2.340/2.299 ms and p95 of 4.482/6.304 ms. WebGPU gave 1.704/1.835 ms and 2.359/3.146 ms respectively. Differences between runs include clock and scheduling variation. Negative deltas do not imply a speedup. The WebGL2 sum showed a repeatable p95 increase of about 1.8 ms despite similar frame pacing.

For a separate Medium WebGL2 control, add `--whole` to the benchmark command and use a fresh output directory. One GPU timer around the entire frame measured 3.056/6.839 ms p50/p95 off and 3.146/7.019 ms on. The +0.180 ms whole-frame p95 difference was much smaller than the difference with separate pass timers.

At fixed poses in pond, lake shore and river at 11:00 and 17:30 with interaction disabled, all six WebGL2 canvas PNGs matched the 0.2.0 baseline (823e096) byte for byte. All six WebGPU page screenshots matched too. Two WebGL2 page screenshots differed by one channel level on up to 197 pixels after compositing.

After building, run `node tools/wade.mjs <output> --rings` on a T1200 with a visible desktop. For each backend it captures a splash, post and rock plus permeable controls for both obstacles at 11:00 and 17:30. The six frames are 50, 200, 300, 450, 650 and 1000 ms after impact. The controls also remove contact foam. Look for a returning front on the impact side away from the contact line. To compare against an older build, pass `--root=<directory>` pointing at the parent of its examples `dist` folder and choose a different output directory.

## CozyRaft integration

The game uses a 30 m patch centred on the raft or on the player while wading. Moving discs follow the leading deck edge, the player and nearby floating timber. Jump entry and timber impacts inject splashes. Low leaves the simulation off. CPU buoyancy remains analytic.

Before the splash rebound change, one Medium windowed Chrome session on the T1200 measured four consecutive runs of at least ten seconds per scene. Only the grid switched between disabled and 192². The far wake stayed enabled. Each EXT_disjoint_timer_query_webgl2 query covered the whole frame, including the rest of the game.

| GPU p95 in ms | Off | On | On | Off |
| --- | ---: | ---: | ---: | ---: |
| BeechRun paddling | 6.08 | 6.08 | 5.97 | 6.13 |
| Stone Door opening | 5.96 | 6.00 | 6.08 | 6.17 |

The largest increase between adjacent off/on samples was 0.04 ms. Earlier runs in separate browser sessions gave much higher GPU p95 with the patch enabled (18.73 and 18.67 ms respectively, versus 6.00 and 5.92 ms disabled). The difference did not recur in the same-browser test. Frame p95 stayed at 18.4–18.5 ms, close to the idle control on the locked desktop. These results do not establish unlocked performance.

On an unlocked T1200 after the rebound change, the same four runs gave 17.36/5.65/5.73/5.80 ms GPU p95 on BeechRun and 5.68/5.74/5.72/5.64 ms at Stone Door. Frame p95 was 16.8 ms throughout. The first disabled run was an outlier. These are whole-frame measurements.
