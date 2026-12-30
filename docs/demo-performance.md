# WebGL2 benchmark

## NVIDIA T1200 Laptop GPU · driver 610.60 · Chrome 158.0.8127.108 · 1920×1080 window

Measured 2026-12-16 with ANGLE D3D11, a 1904×929 CSS viewport and device scale 1. All tiers use the same laptop. Low, Medium and High render at 0.62×, 0.94× and 1.25×. Each row uses the opening camera of its demo or a stationary Highmere lake view at 08:00 in CozyRaft.

All twelve runs averaged 59.96 fps. At Medium, the three demos exceeded the 2 ms water budget even before counting the terrain contribution. The measured game passes took 1.67 ms at the median. This single camera cannot establish the cost across the game.

### Warm GPU time in ms, median / p95

Surface, planar mirror, wake and measured sum entries are median / p95 in milliseconds. The sum combines the three timed passes on each frame before computing percentiles. It includes reflected geometry and the High depth copy. Bands, foam and rings share the surface draw. Swash and drying sand share the opaque terrain shader. WebGL timers cannot separate those instructions. The main terrain draw and shared uploads are outside the sum. The draw and triangle counts are peaks across the three water passes combined.

| Scene | Tier | Surface | Mirror | Wake | Shore alone | Measured sum | Water draws / triangles |
|:---|:---|---:|---:|---:|---:|---:|---:|
| Pond | Low | 0.99 / 2.84 | 0.22 / 2.32 | 0.06 / 2.63 | No bank | 2.08 / 5.14 | 3 / 1,726 |
| Lake | Low | 1.03 / 1.96 | 0.72 / 2.02 | 0.08 / 1.03 | Unavailable | 2.05 / 4.26 | 5 / 214,702 |
| River | Low | 0.75 / 1.10 | 1.24 / 2.30 | 0.09 / 0.91 | Unavailable | 2.12 / 3.99 | 5 / 314,602 |
| CozyRaft | Low | 0.35 / 0.75 | 0.93 / 2.35 | 0.02 / 0.23 | Unavailable | 1.30 / 3.14 | 75 / 228,332 |
| Pond | Medium | 2.21 / 4.95 | 0.26 / 1.95 | 0.10 / 2.43 | No bank | 3.02 / 6.10 | 3 / 1,726 |
| Lake | Medium | 1.97 / 2.45 | 0.74 / 1.78 | 0.11 / 0.80 | Unavailable | 2.94 / 4.71 | 5 / 214,702 |
| River | Medium | 1.11 / 1.79 | 0.40 / 2.19 | 0.10 / 2.31 | Unavailable | 2.35 / 4.59 | 5 / 314,602 |
| CozyRaft | Medium | 0.65 / 0.66 | 0.99 / 1.05 | 0.03 / 0.22 | Unavailable | 1.67 / 2.99 | 81 / 238,136 |
| Pond | High | 3.15 / 5.68 | 0.17 / 1.72 | 0.09 / 2.18 | No bank | 4.14 / 6.64 | 3 / 1,726 |
| Lake | High | 2.84 / 3.77 | 0.32 / 1.84 | 0.07 / 0.23 | Unavailable | 3.37 / 5.54 | 5 / 214,702 |
| River | High | 2.62 / 2.98 | 0.55 / 1.78 | 0.24 / 2.39 | Unavailable | 3.42 / 5.79 | 5 / 314,602 |
| CozyRaft | High | 1.85 / 1.86 | 2.49 / 3.94 | 0.05 / 1.18 | Unavailable | 4.39 / 6.17 | 86 / 249,684 |

### Warm frame cadence

Each scene ran two consecutive windows of at least 10 seconds under an exclusive GPU lock. The first measured animation frame intervals and whole-frame GPU time. The second measured water passes using sibling EXT_disjoint_timer_query_webgl2 queries. The two samples can differ in animation phase and GPU clock speed. Disjoint or unfocused runs fail.

| Scene | Tier | FPS | Frame p50 / p95 / p99 (ms) | Max (ms) | GPU p50 / p95 (ms) | Frame draws / triangles | Frame / pass queries per scope |
|:---|:---|---:|---:|---:|---:|---:|---:|
| Pond | Low | 59.96 | 16.7 / 16.9 / 17 | 17.1 | 1.56 / 6.19 | 5 / 2,371 | 601 / 601 |
| Lake | Low | 59.96 | 16.7 / 16.9 / 17 | 17.1 | 3.02 / 7.44 | 9 / 428,323 | 601 / 601 |
| River | Low | 59.96 | 16.7 / 16.8 / 16.9 | 17.1 | 3.74 / 7.09 | 9 / 628,123 | 601 / 601 |
| CozyRaft | Low | 59.96 | 16.7 / 16.9 / 17 | 17.4 | 3.54 / 7.52 | 131 / 420,533 | 601 / 601 |
| Pond | Medium | 59.96 | 16.7 / 16.8 / 16.9 | 17.4 | 3.30 / 7.10 | 5 / 2,371 | 601 / 601 |
| Lake | Medium | 59.96 | 16.7 / 16.8 / 16.9 | 17 | 2.94 / 7.06 | 9 / 428,323 | 601 / 601 |
| River | Medium | 59.96 | 16.7 / 16.8 / 16.9 | 17 | 2.76 / 6.40 | 9 / 628,123 | 601 / 601 |
| CozyRaft | Medium | 59.96 | 16.7 / 16.8 / 17 | 17.3 | 5.62 / 10.36 | 142 / 436,567 | 601 / 601 |
| Pond | High | 59.96 | 16.7 / 16.8 / 16.9 | 17.1 | 2.96 / 7.11 | 5 / 2,371 | 601 / 601 |
| Lake | High | 59.96 | 16.7 / 16.9 / 17.1 | 17.4 | 5.10 / 9.31 | 9 / 428,323 | 601 / 601 |
| River | High | 59.96 | 16.7 / 16.9 / 17 | 17.5 | 5.24 / 9.74 | 9 / 628,123 | 601 / 601 |
| CozyRaft | High | 59.96 | 16.7 / 16.8 / 17 | 19 | 7.19 / 10.81 | 153 / 474,341 | 601 / 601 |

### First draw and shader startup in ms

One diagnostic sample per page. Each tier starts a fresh Chrome profile for the demos, visiting pond, lake and river in sequence. Each game run has its own profile. Browser and driver caches can carry over. These are first draws in fresh contexts, with no guarantee of a cold driver cache.

The first draw runs through a blocking one-pixel readback. Compile and link are accumulated wall times for all shaders and programs up to that point, including synchronous status checks. In the game, precompilation starts before the first island warmup draw. In the demos most programs compile inside the draw. The columns overlap and should not be added. Serialization affects startup, so these diagnostics cannot predict player load times. All hooks are removed before warm measurements.

| Scene | Tier | First draw | Compile | Link | Shaders / programs |
|:---|:---|---:|---:|---:|---:|
| Pond | Low | 842.9 | 288.5 | 408.9 | 8 / 4 |
| Lake | Low | 763.4 | 140.4 | 463.6 | 12 / 6 |
| River | Low | 297.5 | 141.6 | 9.5 | 12 / 6 |
| CozyRaft | Low | 1079.0 | 638.0 | 7099.0 | 154 / 77 |
| Pond | Medium | 1260.8 | 366.7 | 637.6 | 8 / 4 |
| Lake | Medium | 826.3 | 180.2 | 483.5 | 12 / 6 |
| River | Medium | 298.8 | 148.1 | 6.2 | 12 / 6 |
| CozyRaft | Medium | 1644.8 | 656.4 | 8369.1 | 156 / 78 |
| Pond | High | 950.8 | 325.8 | 476.0 | 8 / 4 |
| Lake | High | 750.9 | 156.4 | 404.9 | 12 / 6 |
| River | High | 331.4 | 169.3 | 6.2 | 12 / 6 |
| CozyRaft | High | 1596.0 | 636.0 | 7328.0 | 156 / 78 |

### Reproduce the demos

Install Chrome and use an idle T1200 with a 60 Hz display. Run `npm ci` and `npm run build`. Create a results directory and run each command separately, keeping Chrome focused.

```sh
npm run bench -- --tier=low --out=results
npm run bench -- --tier=medium --out=results
npm run bench -- --tier=high --out=results
```

Run one GPU workload at a time. The original measurements used an external GPU lock. The standalone runner verifies the adapter and window size and requires an NVIDIA T1200 unless you name another adapter with `--gpu=<name>`. It saves per-tier PNGs, checks tier switching, contact depth, foam and shallow colours, then writes the JSON report. CI checks rendering without collecting timings. The CozyRaft rows use a private host with the same timer functions and require the game assets. The public runner covers the three standalone examples.

For interactive viewing, run `npm run dev` after building. Drag to orbit, scroll to zoom and use Reset view to return to the measurement camera.

## Clear water and submerged objects

Measured on 2026-12-16 at engine revision 7d42096 with the same NVIDIA T1200, driver 610.60, Chrome 158.0.8127.108, window and cameras as above. These are Medium results with the opaque colour and depth resolve enabled. The preceding tables describe the 0.1.0 release. The surface timer now includes the resolve on all tiers. The effect requires an opaque depth-writing scene drawn before the surface in a single-colour depth-stencil target with a perspective camera. The demos and game use linear RGBA16F. Drawing directly to the canvas leaves the procedural bed only.

The first 10 s window measured frame intervals and whole-frame GPU time. The second measured individual water passes. Each GPU scope returned 601 samples. Times are median / p95 in ms. Inline shore work is still part of the surface. Separate swash timing remains unavailable.

| Scene | Surface | Mirror | Wake | Water total | Water draws / triangles | Full GPU | Frame | FPS |
|:--|--:|--:|--:|--:|--:|--:|--:|--:|
| Pond | 3.11 / 5.08 | 0.25 / 1.32 | 0.10 / 2.46 | 3.97 / 6.76 | 3 / 1,726 | 3.90 / 7.45 | 16.70 / 16.90 | 59.96 |
| Lake | 2.07 / 3.46 | 0.25 / 1.64 | 0.05 / 0.13 | 2.38 / 5.09 | 5 / 214,702 | 2.98 / 6.25 | 16.70 / 16.80 | 59.96 |
| River | 1.46 / 2.63 | 0.39 / 2.14 | 0.10 / 0.57 | 2.01 / 4.74 | 5 / 314,602 | 2.90 / 7.07 | 16.70 / 16.80 | 59.96 |
| CozyRaft | 1.18 / 1.20 | 1.29 / 2.83 | 0.03 / 0.25 | 2.51 / 4.70 | 81 / 238,136 | 7.79 / 8.03 | 16.70 / 16.80 | 59.96 |

Cold timings overlap. Times are in ms.

| Scene | Ready | First draw | Compile | Link | Shaders / programs | Whole draws / triangles | Frame p99 / max |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Pond | 3031.8 | 894.6 | 269.7 | 464.5 | 8 / 4 | 5 / 2,371 | 17 / 17.4 |
| Lake | 1446.4 | 970.4 | 157.0 | 529.1 | 12 / 6 | 9 / 428,323 | 16.9 / 17.1 |
| River | 778.5 | 359.3 | 172.4 | 7.9 | 12 / 6 | 9 / 628,123 | 17 / 17.5 |
| CozyRaft | 18289.0 | 1624.7 | 743.8 | 9757.1 | 156 / 78 | 142 / 436,567 | 16.9 / 17.2 |

### Incremental cost in CozyRaft

In the same session at the stationary Highmere view, two more 10 s GPU windows disabled and restored the resolve. The disabled control bypassed the mesh's before-render callback and set the clip uniform to zero. This measures the copy and active fragment work together. It keeps the compiled shader and depth fade in both cases. Each window used the same 81 water draws and 238,136 triangles.

| Medium | Surface median / p95 (ms) | Water total median / p95 (ms) |
|:--|--:|--:|
| Enabled | 1.183 / 1.204 | 2.508 / 4.701 |
| Disabled | 0.836 / 0.841 | 2.157 / 4.209 |
| Restored | 1.184 / 1.204 | 2.510 / 4.363 |

The first enabled surface cost 0.347 ms more at the median and 0.363 ms more at p95. The measured total exceeded the 2 ms target even in the disabled control. Comparing different sessions would also include unrelated changes in mirror timing.

### Low and High controls in CozyRaft

The same Highmere camera and 10 s windows measured the other two presets on the T1200. Low uses the Medium control method. High already used depth for foam. Its disabled control keeps the depth blit and foam, drops the colour blit and compiles out the refraction branch. Delta columns subtract the disabled percentiles from the first enabled percentiles. Percentile differences describe these runs only. They are not per-frame percentiles of the difference.

| Tier | Surface enabled | Disabled | Restored | Added median / p95 | Total enabled | Disabled | Restored |
|:--|--:|--:|--:|--:|--:|--:|--:|
| Low | 0.475 / 1.134 | 0.353 / 0.751 | 0.477 / 1.134 | +0.122 / +0.383 | 1.421 / 3.400 | 1.323 / 3.489 | 1.428 / 3.666 |
| High | 1.721 / 2.073 | 1.805 / 1.823 | 2.049 / 2.065 | -0.084 / +0.250 | 4.482 / 6.366 | 4.343 / 6.586 | 4.600 / 7.102 |

| Tier | Mirror | Wake | Water draws / triangles | Full GPU | Frame | FPS | Frame p99 / max | Whole draws / triangles | Ready / first draw | Compile / link |
|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| Low | 0.915 / 1.749 | 0.022 / 0.381 | 75 / 228,332 | 3.534 / 7.971 | 16.700 / 16.800 | 59.96 | 17 / 17.4 | 131 / 420,533 | 20062.1 / 1293.4 | 868.7 / 10231.9 |
| High | 2.109 / 3.786 | 0.047 / 1.175 | 86 / 249,684 | 7.178 / 9.570 | 16.700 / 16.800 | 59.96 | 17 / 17.3 | 153 / 474,341 | 17838.7 / 1823.5 | 769.2 / 9317.7 |

The High median changed from 1.721 to 2.049 ms between enabled windows. The disabled median fell between them, so the incremental median is inconclusive. Both enabled p95 readings were about 0.25 ms above the disabled p95.

## Waterline depth reuse in Highmere

CozyWater 6901dd3. T1200 windowed Chrome at 1920 x 1080. The camera and 10 s warm windows reproduce the HM-03 control from the preceding measurement. Each row reports GPU median / p95 in milliseconds. Enabled and restored bracket the disabled window. High keeps its depth-only foam copy in the control. Low and Medium bypass the whole resolve. The full frame measurement precedes the three water windows.

|Tier|Window|Surface|Mirror|Wake|Water total|Water draws|Triangles|Samples|
|---|---|---|---|---|---|---|---|---|
|low|enabled|0.482 / 1.131|0.932 / 2.580|0.022 / 0.470|1.445 / 3.851|75|228332|601|
|low|disabled|0.359 / 0.758|0.926 / 2.202|0.021 / 0.118|1.310 / 3.475|75|228332|601|
|low|restored|0.479 / 1.130|0.915 / 1.750|0.022 / 0.362|1.420 / 3.625|75|228332|601|
|medium|enabled|0.981 / 1.053|1.075 / 1.165|0.027 / 0.303|2.096 / 4.116|81|238136|601|
|medium|disabled|0.731 / 0.854|1.126 / 1.337|0.029 / 0.310|1.904 / 3.890|81|238136|601|
|medium|restored|1.059 / 1.210|1.166 / 2.220|0.030 / 0.223|2.268 / 4.298|81|238136|601|
|high|enabled|1.704 / 2.038|2.147 / 2.522|0.045 / 1.052|3.915 / 5.544|86|249684|601|
|high|disabled|1.676 / 1.815|2.356 / 2.551|0.049 / 1.237|4.108 / 5.731|86|249684|601|
|high|restored|2.014 / 2.034|2.509 / 2.660|0.051 / 1.019|4.580 / 6.265|86|249684|601|

|Tier|Frame p50 / p95 / p99 / max|FPS|Full GPU p50 / p95|Draws / triangles|Ready / first draw|Compile / link|
|---|---|---|---|---|---|---|
|low|16.70 / 16.80 / 16.90 / 17.30|59.96|3.54 / 7.64|131 / 420,533|20816.80 / 1759.30|907.60 / 10936.70|
|medium|16.70 / 16.80 / 16.90 / 17.10|59.96|5.70 / 5.87|142 / 436,567|19765.00 / 1943.00|886.40 / 10200.30|
|high|16.70 / 16.90 / 16.90 / 17.00|59.96|7.29 / 8.64|153 / 474,341|19458.40 / 2156.20|862.70 / 10655.70|

Measured on 2026-12-16 with Chrome 158.0.8127.108 on the same laptop. Cold columns overlap. The README reports the range across both enabled windows after subtracting the disabled surface timings at the corresponding percentile. High still shows substantial median variation. Its p95 difference was stable at 0.22 ms. The two Medium water medians exceeded 2 ms even as the full frame held 60 fps.

## WebGPU and WebGL2 demo comparison for 0.2.0

NVIDIA T1200 Laptop GPU, driver 610.60, Chrome 158.0.8127.108 on Windows, 2026-12-16. The 1920×1080 window had a 1904×929 viewport at device scale 1. Both APIs used the same demo cameras with submerged objects enabled. The render scales were 0.62, 0.94 and 1.25 for Low, Medium and High. CozyRaft still uses WebGL2.

### Water passes

GPU milliseconds per frame, median / p95. We summed pass times on each frame before taking percentiles. The water geometry counts include the reflected scene. The main terrain draw is excluded. Bands, foam and rings run inside the surface shader. The beach sheet and drying sand run inside the terrain shader. Neither API exposes a separate timer for those instructions.

WebGPU uses timestamp writes at native render pass boundaries. The benchmark identifies the surface by its draw after three.js copies opaque colour and depth. Those copies fall outside the timed render passes. The WebGL2 surface query includes its blit. WebGPU includes render passes while the mirror or wake target is bound, including mirror mip generation. The APIs cover different work, so use frame cadence alongside the measured sums. Chrome returned WebGPU times in steps of 0.065536 ms. A zero median for a short pass means the timestamps often landed in the same step.

All 18 runs averaged 59.96 fps with a 16.8 ms frame p95. The Medium WebGPU medians exceeded the 2 ms water target in all three demos. The surface took the largest share in each case. The WebGPU river also reached 894,234 triangles across the whole frame. The WebGPU demo updates shadows while the WebGL2 demo freezes the shadow map after setup.

| Demo and tier | API | Surface | Mirror | Wake | Measured sum | Water draws / triangles | Samples |
|---|---|---:|---:|---:|---:|---:|---:|
| Pond Low | WebGL2 | 1.40 / 3.96 | 0.21 / 1.30 | 0.05 / 2.38 | 2.51 / 5.68 | 3 / 1,726 | 601 |
| Lake shore Low | WebGL2 | 1.48 / 3.29 | 0.69 / 1.67 | 0.08 / 0.23 | 2.29 / 4.70 | 5 / 214,702 | 601 |
| River Low | WebGL2 | 1.32 / 2.73 | 1.23 / 2.22 | 0.10 / 0.33 | 2.66 / 4.45 | 5 / 314,602 | 601 |
| Pond Low | WebGPU | 1.18 / 3.87 | 0.07 / 0.13 | 0.00 / 0.07 | 1.31 / 4.06 | 3 / 1,725 | 601 |
| Lake shore Low | WebGPU | 1.25 / 2.56 | 0.46 / 0.52 | 0.00 / 0.07 | 1.77 / 3.01 | 5 / 214,701 | 601 |
| River Low | WebGPU | 0.72 / 0.98 | 0.39 / 1.11 | 0.07 / 0.07 | 1.11 / 2.10 | 5 / 314,601 | 601 |
| Pond Medium | WebGL2 | 3.09 / 4.72 | 0.26 / 1.26 | 0.10 / 2.09 | 3.74 / 6.14 | 3 / 1,726 | 601 |
| Lake shore Medium | WebGL2 | 2.05 / 3.42 | 0.28 / 1.64 | 0.05 / 0.22 | 2.84 / 5.11 | 5 / 214,702 | 601 |
| River Medium | WebGL2 | 1.44 / 2.62 | 0.38 / 1.59 | 0.10 / 0.45 | 1.94 / 4.51 | 5 / 314,602 | 601 |
| Pond Medium | WebGPU | 2.88 / 3.74 | 0.07 / 0.13 | 0.07 / 0.07 | 3.01 / 3.87 | 3 / 1,725 | 601 |
| Lake shore Medium | WebGPU | 2.36 / 3.21 | 0.20 / 0.26 | 0.07 / 0.07 | 2.62 / 3.47 | 5 / 214,701 | 601 |
| River Medium | WebGPU | 1.77 / 1.84 | 0.39 / 0.46 | 0.07 / 0.13 | 2.29 / 2.36 | 5 / 314,601 | 601 |
| Pond High | WebGL2 | 3.26 / 5.61 | 0.18 / 1.22 | 0.10 / 2.60 | 4.38 / 6.94 | 3 / 1,726 | 601 |
| Lake shore High | WebGL2 | 3.59 / 4.05 | 0.33 / 1.41 | 0.08 / 0.11 | 4.02 / 5.71 | 5 / 214,702 | 601 |
| River High | WebGL2 | 2.87 / 3.48 | 0.53 / 1.44 | 0.23 / 1.38 | 3.63 / 5.44 | 5 / 314,602 | 601 |
| Pond High | WebGPU | 4.19 / 4.98 | 0.07 / 0.13 | 0.07 / 0.13 | 4.39 / 5.18 | 3 / 1,725 | 601 |
| Lake shore High | WebGPU | 2.75 / 3.41 | 0.20 / 0.20 | 0.07 / 0.07 | 3.01 / 3.60 | 5 / 214,701 | 601 |
| River High | WebGPU | 1.97 / 1.97 | 0.26 / 0.33 | 0.13 / 0.13 | 2.36 / 2.42 | 5 / 314,601 | 601 |

### Warm frames

The first window records requestAnimationFrame deltas in milliseconds for at least ten seconds. The next window times individual passes for at least ten seconds. GPU query readbacks run only in the second window on WebGPU. Counts are peak renderer statistics. Native WebGPU uses the three.js drawCalls counter. Renderer statistics omit backend-internal draws such as mip generation.

| Demo and tier | API | Frame p50 / p95 / p99 / max | FPS | Draws / triangles | Samples |
|---|---|---:|---:|---:|---:|
| Pond Low | WebGL2 | 16.7 / 16.8 / 16.9 / 17 | 59.96 | 5 / 2,371 | 600 |
| Lake shore Low | WebGL2 | 16.7 / 16.8 / 16.9 / 17.2 | 59.96 | 9 / 428,323 | 600 |
| River Low | WebGL2 | 16.7 / 16.8 / 17 / 17.2 | 59.96 | 9 / 628,123 | 600 |
| Pond Low | WebGPU | 16.7 / 16.8 / 16.9 / 17.3 | 59.96 | 5 / 2,370 | 600 |
| Lake shore Low | WebGPU | 16.7 / 16.8 / 16.9 / 17 | 59.96 | 11 / 494,274 | 600 |
| River Low | WebGPU | 16.7 / 16.8 / 16.9 / 17 | 59.96 | 11 / 894,234 | 600 |
| Pond Medium | WebGL2 | 16.7 / 16.8 / 16.9 / 17.2 | 59.96 | 5 / 2,371 | 600 |
| Lake shore Medium | WebGL2 | 16.7 / 16.8 / 16.9 / 17.1 | 59.96 | 9 / 428,323 | 600 |
| River Medium | WebGL2 | 16.7 / 16.8 / 16.9 / 17.1 | 59.96 | 9 / 628,123 | 600 |
| Pond Medium | WebGPU | 16.7 / 16.8 / 16.9 / 17.1 | 59.96 | 5 / 2,370 | 600 |
| Lake shore Medium | WebGPU | 16.7 / 16.8 / 16.9 / 17.1 | 59.96 | 11 / 494,274 | 600 |
| River Medium | WebGPU | 16.7 / 16.8 / 16.9 / 17 | 59.96 | 11 / 894,234 | 600 |
| Pond High | WebGL2 | 16.7 / 16.8 / 16.9 / 17.2 | 59.96 | 5 / 2,371 | 600 |
| Lake shore High | WebGL2 | 16.7 / 16.8 / 16.9 / 17.2 | 59.96 | 9 / 428,323 | 600 |
| River High | WebGL2 | 16.7 / 16.8 / 16.9 / 17.1 | 59.96 | 9 / 628,123 | 600 |
| Pond High | WebGPU | 16.7 / 16.8 / 16.9 / 17.1 | 59.96 | 5 / 2,370 | 600 |
| Lake shore High | WebGPU | 16.7 / 16.8 / 16.9 / 17.2 | 59.96 | 11 / 494,274 | 600 |
| River High | WebGPU | 16.7 / 16.8 / 16.9 / 17.1 | 59.96 | 11 / 894,234 | 600 |

### First frame and pipeline startup

One diagnostic observation per page, in milliseconds. Each API and tier starts in a fresh Chrome profile and visits pond, lake and river in order. Browser and driver caches may carry over. Ready is elapsed time since navigation. First frame starts immediately before the first update. WebGPU waits for the first submission to complete. The shader and pipeline columns measure synchronous time inside createShaderModule and createRenderPipeline across the whole scene. Deferred compilation can finish later and has no separate timer. WebGL2 forces compile and link status checks and waits for a pixel readback. Columns overlap.

| Demo and tier | API | Ready | First frame | Shader calls | Pipeline or link calls | Shaders / pipelines |
|---|---|---:|---:|---:|---:|---:|
| Pond Low | WebGL2 | 3036.2 | 1009.9 | 354.0 | 488.4 | 8 / 4 |
| Lake shore Low | WebGL2 | 1030.1 | 707.9 | 133.5 | 409.5 | 12 / 6 |
| River Low | WebGL2 | 656.6 | 285.0 | 129.3 | 6.6 | 12 / 6 |
| Pond Low | WebGPU | 2474.0 | 647.2 | 0.4 | 0.3 | 9 / 8 |
| Lake shore Low | WebGPU | 906.5 | 289.1 | 0.7 | 0.4 | 13 / 11 |
| River Low | WebGPU | 839.6 | 285.8 | 0.3 | 0.4 | 13 / 11 |
| Pond Medium | WebGL2 | 2155.7 | 739.2 | 211.1 | 407.7 | 8 / 4 |
| Lake shore Medium | WebGL2 | 1140.1 | 772.3 | 136.9 | 463.8 | 12 / 6 |
| River Medium | WebGL2 | 770.2 | 351.9 | 158.1 | 8.0 | 12 / 6 |
| Pond Medium | WebGPU | 2994.9 | 968.7 | 0.6 | 0.4 | 9 / 8 |
| Lake shore Medium | WebGPU | 928.4 | 287.8 | 0.7 | 0.7 | 13 / 11 |
| River Medium | WebGPU | 829.5 | 213.9 | 0.6 | 0.3 | 13 / 11 |
| Pond High | WebGL2 | 2280.5 | 797.6 | 246.7 | 414.5 | 8 / 4 |
| Lake shore High | WebGL2 | 1135.2 | 778.5 | 160.2 | 445.0 | 12 / 6 |
| River High | WebGL2 | 809.8 | 368.8 | 185.3 | 9.0 | 12 / 6 |
| Pond High | WebGPU | 2214.8 | 576.1 | 0.5 | 0.2 | 9 / 8 |
| Lake shore High | WebGPU | 967.9 | 301.9 | 0.9 | 0.5 | 13 / 11 |
| River High | WebGPU | 937.3 | 299.6 | 0.5 | 0.7 | 13 / 11 |

### Reproduce the paired runs

Build the demos first. Run each command separately on the T1200 with Chrome in the foreground. Repeat with low and high. The probe requires native NVIDIA WebGPU. When timestamp queries are unavailable, the JSON reports null for passes and still provides startup and frame cadence.

```sh
npm run build
npm run bench -- --tier=medium --out=results
npm run bench -- --webgpu --tier=medium --out=results
```

## Changes since 0.4.3 on an RTX 3070

NVIDIA GeForce RTX 3070 Laptop GPU, driver 555.97, Chrome on Windows, 2026-12-30, High. This is another machine and another method than in the T1200 tables above, so the numbers cannot be compared with them.

`tools/replay-bench.mjs` drew the same frames with the old and the new build in six pairs of runs, at a drawing size of 2380×1161 and without the display's frame limit. Each change was compared with the build before it. The numbers are mean GPU times in ms, averaged over the pairs. In every row the new build was faster in all six pairs.

| Change | Scene | Before | After | Saved |
|:---|:---|---:|---:|---:|
| WebGL2 wake pass, skipped without wakes | Idle water | 0.040 | 0.000 | 0.040 |
| WebGPU water pass, no spark reads without glow | Idle water | 2.139 | 2.105 | 0.035 |
| WebGPU water pass, no spark reads without glow | Boat | 2.131 | 2.099 | 0.032 |
| WebGPU water pass, no spark reads without glow | Lake | 2.787 | 2.764 | 0.023 |
| WebGPU water pass, no spark reads without glow | Pond | 2.103 | 2.087 | 0.016 |
| WebGPU water pass, no spark reads without glow | River | 1.069 | 1.055 | 0.014 |
| WebGPU water pass, no spark reads without glow | Island | 2.468 | 2.465 | 0.004 |
| WebGPU water pass, no foam reads without foam | Idle water | 2.105 | 2.044 | 0.062 |
| WebGPU water pass, no foam reads without foam | Boat | 2.103 | 2.066 | 0.036 |
| WebGPU water pass, no foam reads without foam | Lake | 2.765 | 2.685 | 0.080 |
| WebGPU water pass, no foam reads without foam | Pond | 2.090 | 2.036 | 0.053 |
| WebGPU water pass, no foam reads without foam | River | 1.055 | 1.053 | 0.002 |
| WebGPU water pass, no foam reads without foam | Island | 2.464 | 2.359 | 0.105 |

One fix costs time instead. WebGPU now draws shallow water along a beach as bright as WebGL2 does. On High that adds 0.040 ms per frame in the Lake, 0.013 ms in Golden Beach and 0.008 ms on idle water, from four pairs of runs.

In the table above, Golden Beach has no result: the GPU overheated during its runs, and the times of the old build alone varied by 33%.

Height queries on the CPU, median time of one call in Node. The steps were made and measured one after the other.

| Step | Call | Before (ns) | After (ns) |
|:---|:---|---:|---:|
| Swell | Sea `heightAt` | 2108 | 1422 |
| Depth and current | Lake `heightAt` | 465 | 369 |
| Depth and current | River `heightAt` | 543 | 395 |
| `Floater` | Lake `update` | 2509 | 2052 |

### Several boats with a foam trail

The same GPU, Chrome and method on 2026-12-30: the Powerboat race with four moving boats, of which one, two or all four had a foam trail (`?foam=1`, `2` or `4`). Median GPU times in ms on High, where "All passes" adds up the mirror, wake, foam map and water of each frame.

| Renderer | Boats with foam | Foam map | Water pass | All passes, median | All passes, p95 |
|:---|---:|---:|---:|---:|---:|
| WebGL2 | 1 | 0.080 | 1.466 | 1.794 | 1.861 |
| WebGL2 | 2 | 0.163 | 1.463 | 1.847 | 1.946 |
| WebGL2 | 4 | 0.197 | 1.470 | 1.922 | 2.061 |
| WebGPU | 1 | 0.081 | 2.004 | 2.301 | 2.331 |
| WebGPU | 2 | 0.155 | 2.005 | 2.365 | 2.442 |
| WebGPU | 4 | 0.181 | 2.005 | 2.410 | 2.472 |

- Four boats take 0.11 to 0.13 ms more than one, and on Medium 0.10 (WebGPU) to 0.18 ms (WebGL2). The water pass costs the same, since it still reads one map.
- On the CPU, `water.update` takes 0.4 to 0.7 ms longer with four trails than with one.
- The foam map takes 6 MB for one boat and 22 MB for two to four.
- In the Fast boat example, which has one boat, the build before and after this change took the same time on both renderers.
- On WebGL2 the water pass took about 1.1 ms in some frames and 1.47 ms in most, in shares that changed from run to run. Its mean therefore varied by 5 to 13% between equal runs, above the 2% aimed for, and the table shows medians over all pairs. The WebGPU runs stayed within 0.2%.
