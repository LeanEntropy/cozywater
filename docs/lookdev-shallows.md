# Clear shallows

## Baseline with 0.3.0

Run `npm run dev` and visit `/lookdev-shallows/` with `?off` for the baseline, or `/lookdev-shallows/?cinema` for the new supersampled view. Both use the same fixed camera and seeded geometry. The wader is a static stand-in with periodic splash impulses. All geometry was made for this study.

The composition is close. The light passing through the water is the largest gap. **Both settings score 5.5/10** in this first comparison. Supersampling smooths the silhouettes but leaves the bed looking nearly stationary. Six frames sampled 150 ms apart show weak bands around the legs. The bright moving network of light on the reference stones is missing.

| WebGL2, Chrome, NVIDIA T1200 | Medium | Cinema |
|---|---:|---:|
| Render size | 1310 × 873 | 2787 × 1858 |
| Interactive grid across 14 m | 192² | 512² |
| Frame p50 / p95 / p99 (ms) | 16.7 / 16.8 / 16.8 | 16.7 / 16.8 / 16.8 |
| GPU p50 / p95 (ms) | 2.93 / 6.48 | 6.13 / 6.19 |
| Draws / triangles | 9 / 616,449 | 9 / 616,449 |

Each run used 606 animation frames in 10.1 seconds after warmup in a 1920 × 1080 window. The browser paced both runs at 60 Hz. GPU queries span the whole render including presentation via EXT_disjoint_timer_query_webgl2. Compare median cost here. The Medium tail is noisy. Excluding submerged meshes from the planar reflection brought the first pass below one million triangles.

## Experimental WebGL2 optics

The new example defaults to the tiled version. Use `?off` for the baseline, `?ray` for refraction, `?focus` to add tiled caustics, `?fine` to add the filtered highlights and the plain URL to include spectral transmission. Add `jacobian` to switch focusing methods or `cinema` for supersampling. The example also uses a lighter deep blue with optics enabled.

The library defaults stay unchanged. Set `optics: { bentRay: true, caustics: "tile", fineGlitter: true, spectral: true }` on WebGL2 Water. Render through a perspective camera to a color target with depth and stencil so the shader can read submerged geometry. The ray projects onto a local plane at the first depth sample. It amplifies wave tilt and rejects dry silhouettes and large depth jumps. A single screen-space lookup cannot reveal occluded surfaces. The wreck edges sometimes break up.

The tiled method uses moving noise contours warped by wave slopes. The Jacobian estimates focusing from changes in projected area using finite differences of a repeating slope field. Both approximate sunlight in bed coordinates. Neither solves light transport from the simulation. The tile kept more contrast on the stones and cost less. The Jacobian made the upper bank too white.

### T1200 results

Paired GPU queries via EXT_disjoint_timer_query_webgl2, 150 pairs per row, alternating order within each animation frame after shader warmup. Both draws advance by 1/120 s. These are incremental differences in whole-render time on Medium at fixed scene colors. Small differences are noisy.

| Added feature | Median ms | p95 ms |
|---|---:|---:|
| Bent ray | 0.064 | 0.130 |
| Tile over ray | 0.042 | 0.085 |
| Jacobian over ray | 0.066 | 0.118 |
| Fine normals and filtered GGX over tile | 0.013 | 0.059 |
| Spectral transmission and Fresnel over fine | 0.097 | 0.148 |
| All with tile vs disabled | 0.204 | 0.262 |

Separate normal playback runs with all effects took 16.7/16.8/16.9 ms frame p50/p95/p99 on both tiers over 606 frames each. GPU median/p95 was 3.13/6.87 ms Medium and 5.98/6.79 ms Cinema. Both retained 9 draws and 616,449 triangles. All twelve disabled JPEG captures matched the previous build byte for byte. This checks the fixed scene at six instants per tier.

**Interim scores are 6.8/10 Medium and 6.9/10 Cinema.** The moving light and bending rings are visible at 60 Hz. Supersampling helps fine edges. The posts still lack distinct rings and dark reflections. The stones look oversized and pale. The bank, cloak and timber need more varied forms and surface detail. Scene lighting, bloom, grade and the final comparison are pending.
