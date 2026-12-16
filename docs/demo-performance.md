# WebGL2 examples on Medium

## NVIDIA T1200 Laptop GPU · driver 610.60 · Chrome 158.0.8127.108 · 1920×1080 window

Measured on 2026-12-16 with ANGLE D3D11. The page viewport was 1904×929 CSS pixels at device scale 1. Medium uses 0.94 render scale, a 640 px mirror and a 256 px wake field.

| Scene | FPS | Frame p50 / p95 / p99 (ms) | Max (ms) | Frame GPU p50 / p95 (ms) | Frame draws / triangles |
|---|---:|---:|---:|---:|---:|
| Pond | 59.96 | 16.7 / 16.8 / 17.0 | 17.4 | 3.37 / 7.17 | 5 / 2,371 |
| Lake | 59.96 | 16.7 / 16.9 / 17.0 | 17.4 | 2.55 / 7.58 | 9 / 428,323 |
| River | 59.96 | 16.7 / 16.9 / 17.0 | 17.1 | 2.86 / 6.95 | 9 / 628,123 |

## GPU time by pass, median / p95 in ms

| Scene | Surface | Mirror | Wake | Shore alone | Measured sum | Added draws / triangles |
|---|---:|---:|---:|---|---:|---:|
| Pond | 2.29 / 4.69 | 0.25 / 1.65 | 0.10 / 1.94 | No shore | 2.93 / 5.90 | 3 / 1,726 |
| Lake | 1.75 / 2.40 | 0.73 / 1.75 | 0.11 / 0.96 | Unavailable | 2.82 / 4.79 | 5 / 214,702 |
| River | 1.16 / 1.79 | 0.50 / 2.18 | 0.11 / 1.30 | Unavailable | 2.22 / 4.19 | 5 / 314,602 |

Each example sustained the display cadence. All three measured sums exceeded the 2 ms median target. Shore bands and contact foam run inside the surface shader. Terrain swash shares the host terrain draw, so its main-view cost falls outside this sum. The mirror includes reflected scene geometry. Added draw counts include the reflection, field and surface.

A GPU lock serialized local runs. Each scene warmed up before 600 animation frame intervals and 601 whole-frame queries, followed by a separate 601-frame pass run. Both windows lasted over ten seconds. The timer uses EXT_disjoint_timer_query_webgl2 and rejects disjoint or unfocused runs. The measured sum uses per-frame totals before computing percentiles. Whole-frame and pass samples cover different animation phases and GPU clock states. Cold startup and shader compilation are excluded.

## Reproduce

Run `npm ci`, `npm run build`, then `npm run bench -- --tier=medium` with Chrome installed and the GPU available exclusively. The local runner requires the reference T1200. Use `--out=folder` with an existing directory for JSON and captures. Choose `--tier=low` or `--tier=high` to change the timed tier. The subsequent visual checks always return to Medium. CI runs functional assertions only.

For interactive viewing, run `npm run dev` after building. Drag to orbit, scroll to zoom and use Reset view to return to the measurement camera.
