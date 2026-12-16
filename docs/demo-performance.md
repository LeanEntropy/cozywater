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

Run one GPU workload at a time. The original measurements used an external GPU lock. The standalone runner verifies the adapter and window size and requires an NVIDIA T1200. It saves per-tier PNGs, checks tier switching, contact depth, foam and shallow colours, then writes the JSON report. CI checks rendering without collecting timings. The CozyRaft rows use a private host with the same timer functions and require the game assets. The public runner covers the three standalone examples.

For interactive viewing, run `npm run dev` after building. Drag to orbit, scroll to zoom and use Reset view to return to the measurement camera.
