# Clear shallows

## Baseline with 0.3.0

Run `npm run dev` and visit `/lookdev-shallows/` for Medium or `/lookdev-shallows/?cinema` for the supersampled view. Both use the same fixed camera and seeded geometry. The wader is a static stand-in with periodic splash impulses. All geometry was made for this study.

The composition is close. The light passing through the water is the largest gap. **Both settings score 5.5/10** in this first comparison. Supersampling smooths the silhouettes but leaves the bed looking nearly stationary. Six frames sampled 150 ms apart show weak bands around the legs. The bright moving network of light on the reference stones is missing.

| WebGL2, Chrome, NVIDIA T1200 | Medium | Cinema |
|---|---:|---:|
| Render size | 1310 × 873 | 2787 × 1858 |
| Interactive grid across 14 m | 192² | 512² |
| Frame p50 / p95 / p99 (ms) | 16.7 / 16.8 / 16.8 | 16.7 / 16.8 / 16.8 |
| GPU p50 / p95 (ms) | 2.93 / 6.48 | 6.13 / 6.19 |
| Draws / triangles | 9 / 616,449 | 9 / 616,449 |

Each run used 606 animation frames in 10.1 seconds after warmup in a 1920 × 1080 window. The browser paced both runs at 60 Hz. GPU queries span the whole render including presentation via EXT_disjoint_timer_query_webgl2. Compare median cost here. The Medium tail is noisy. Excluding submerged meshes from the planar reflection brought the first pass below one million triangles.

## Remaining work in order of visual impact

1. Project moving sunlight onto the actual pebbles and hull. Compare a wave-driven tile with focusing derived from the refracted ray field.
2. Make the bed visibly bend under rings while keeping the dry parts of the posts and wader out of the lookup.
3. Replace the broad glare on the right with smaller filtered highlights. Preserve the aqua shelf and deepen the channel.
4. Break up the straight bank, exposed back edge and uniform leaves. Weather the timber and soften the rigid cloak. These are scene issues.

The baseline uses the existing water library. Technique costs and the final real-time and Cinema comparison are pending.
