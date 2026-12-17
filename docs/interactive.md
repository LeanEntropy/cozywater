# Interactive water (0.3.0 in development)

Both `cozywater` (WebGL2) and `cozywater/webgpu` (native WebGPU) support an optional local wave simulation. Initialize the WebGPU renderer before use. Optional buoyancy readback remains in development.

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

The solver uses the primary shore SDF and the first 16 registered obstacles intersecting the patch circle in registration order. A mesh obstacle uses its bounding sphere. Solids return the neighbouring water height at their boundary, which reflects incoming waves. Overlapping bodies at distinct levels do not have independent simulations.

## Timing, costs and limits

- At enable time Medium selects 192², High and Ultra select 256². Low returns false unless an explicit resolution is supplied. Pass an even resolution from 16 through 512 and a size from 1 to 1000 m. Re-enable after a tier change to select the new resolution.
- Each tick uses one WebGL2 draw at patch resolution or one WebGPU TSL compute dispatch with one invocation per cell. Two RGBA16F targets cost 576 KiB on Medium and 1 MiB on High. WebGL2 requires half-float colour attachments. Native WebGPU uses a pair of storage textures. The surface samples displacement in the vertex stage and cached gradients in the fragment stage. End-to-end GPU cost is still unmeasured.
- The fixed 60 Hz damped wave solver advances at most eight steps per update, dropping excess elapsed time after a long pause. Speed is 4 m/s or slower on fine grids to keep the squared Courant number at or below 0.45. Heights are bounded at ±0.45 m. Scrolling copies whole texels by integer lookup and zeroes uncovered cells.
- The analytic surface remains active everywhere. Between 34% and 49% of the width from the centre, the patch fades out radially and the existing wake fades in. Register near-field bodies as disturbers as well as wake sources to keep their far trails. Strong slopes feed the existing wake foam texture. Surface gradients lag height by one tick. CPU queries remain analytic and gameplay performs no patch readback.

## Duckling Cove

Run `npm run dev` and open `/demos/wade/` on the local server. Move with WASD or the arrow keys. Walk down the sand into the water and click beside the rope post to send a ring around it. Drag to orbit and scroll to zoom. A log raft circles past the cove. Two moving discs along its bow drive the near field. Switch ripples off to see the analytic surface and conventional wake alone.

Use the controls to compare 11:00 with golden hour and WebGL2 with native WebGPU. Switching lighting or renderer reloads the scene. Changing quality resets ripples to the tier default. Low starts off and uses 128² if explicitly enabled.

After building, run `node tools/wade.mjs <output-directory>` on the T1200 with port 4801 free. The tool times ten seconds of live play on each backend, checks the toggles and captures six fixed-step frames per sequence. Wading and bow wave share a take at 250 ms intervals with a matching disabled take. Splash and post frames start 50 ms after the click and advance by 150 ms. The `openPost` control omits obstacle registration while retaining the visible post, so its contact foam also changes. Compare moving arcs away from the post to distinguish reflection from contact foam.

## Hardware check

After building, run `node tools/interactive-smoke.mjs <output-directory>` on the T1200 in windowed Chrome. Append `--webgpu` and use a different output directory to check native compute. This diagnostic uses asynchronous test-only texture reads. It records six frames at a fixed analytic time, checks patch-off image equality, compares reflected pressure with the obstacle removed, and samples the field every 600 ticks during 36,000 consecutive splash updates. The ten minutes are simulation time. It also compares the central heights after scrolling seven cells on X and minus four on Z with a stationary control.

The final ten seconds measure one Medium tick per frame on a 192 by 192 grid with one moving body and periodic splashes. The test draws a 960 by 540 surface with reflections and far wakes disabled. The solver query excludes surface rendering. WebGPU waits for the timestamp results during this diagnostic. Hardware timings vary and the WebGPU timer is quantized.

| T1200 backend | Timer | Solver p50 / p95 ms | Frame p50 / p95 ms |
| --- | --- | --- | --- |
| WebGL2 | EXT_disjoint_timer_query_webgl2 | 0.129 / 0.142 | 17.7 / 18.5 |
| WebGPU | timestamp-query (compute) | 0.131 / 0.131 | 17.7 / 18.5 |

In this scene both backends reproduced their own pre-interaction image after disabling the patch. Both measured a 1.67 cm upstream height difference with the post enabled. Game integration and the total cost including surface sampling remain to be measured.
