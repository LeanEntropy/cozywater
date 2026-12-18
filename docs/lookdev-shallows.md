# Clear shallows

## Round two, reflection and wreck review

Ultra now shows three dark reflections under the posts, distinct ribs across the submerged floor and cloud breaks across the deeper water. The reference still has finer concentric highlights, a broader turquoise pool and more natural wood and foliage. Cinema improves the edges of leaves and the thin lines on the water. Ultra gives most of the visual gain.

### What changed

The flat mirror contained a complete copy of each post. Measuring the texture footprint after the ripple displacement blurred it into the sky. Reducing the mip bias recovered the posts but made the wood reflections jagged. The WebGL2 spectral path now uses the flat projection for filtering and displaces the sample itself. At reflection strengths above one, dark reflected objects get extra weight. The scattering approximation also returns less light over dark surfaces. These are artistic controls. They do not solve light transport.

These captures used staggered fish rises and timed impulses around the posts. Version 0.3.3 removed both, as nothing visible caused them: the surface now moves with the wind alone. A separate test isolates an actual rebound. Ultra and Cinema share an additional cloud dome in the reflection pass, uneven cobbles and cross ribs. Medium keeps the plain sky and simpler geometry.

Headed Chrome on NVIDIA T1200 Laptop GPU, WebGL2, more than ten seconds per tier after warmup. GPU queries cover the full draw. The Cinema camera keeps the 3:2 study frame with four jittered samples per tick. These are measurements of the study alone.

| Tier | /10 | Pixels | Frames | Frame p50 / p95 / p99 / max ms | GPU p50 / p95 ms | Calls / triangles |
|---|---:|---|---:|---|---|---|
| Medium | 7.6 | 1310 x 873 | 571 | 17.6 / 18.3 / 18.7 / 32.9 | 3.533 / 5.552 | 9 / 858,361 |
| Ultra | 8.0 | 1742 x 1161 | 570 | 17.6 / 18.4 / 18.7 / 33.1 | 5.76 / 5.99 | 10 / 1,669,405 |
| Cinema | 8.1 | 3840 x 2560 | 144 | 70.1 / 72.3 / 571.5 / 583.3 | 64.809 / 64.87 | 31 / 6,407,673 |

The boundary creates a small returning arc at 0.62 to 0.72 seconds. Cinema again had two long browser intervals exceeding 500 ms, despite a maximum GPU sample of 65.15 ms. The cause is unknown. No film was rendered.

Local review files in the game workspace under prototypes/astra-game/captures/206/ include compare.jpg (concept, Ultra, Cinema), tiers.jpg, motion.jpg (six samples from 0.70 to 1.45 seconds), filter.jpg (mirror diagnostics) and rebound.jpg. The last sheet compares a single splash one metre from the middle post with its solver boundary disabled and enabled. The bottom row magnifies the absolute difference five times. The scene geometry remains identical. Use ?probe&rebound=control or ?probe&rebound=solid and advance window.shallows.draw(1/60) for 13, 19, 25, 31, 37 and 43 total ticks.

## Round two, first pass

The study now opens on **Ultra**. Use `/lookdev-shallows/?medium` for a lower resolution comparison or `?cinema` for four jittered views accumulated in linear light before the grade. Cinema keeps the original 3:2 study camera at 3840 pixels wide. The planned 16:9 film will use its own framing. No film was rendered in this test.

The boat has a continuous floor, longitudinal planks, a keel and darker wet grain. Its stern sits in a trough cut into the bed. Warm stones now have deeper sides, a darker base and patches of moss. A clearer patch of sand under the traveller gives the rings more contrast. The spectral shader respects the reflection multiplier and limits sky highlights to a narrow part of each ripple.

Ultra uses a 512 x 512 patch across 30 m, the full reflection and wake targets, 4096 PCF shadows and finer stone meshes. Medium uses 192 x 192 across 14 m and 2048 shadows. Both use bent rays, tiled caustics, fine glitter and spectral transmission. Packing 512 cells into the old 14 m patch slowed the rings because the solver caps the distance a wave can travel per step. Widening the patch let the waves spread farther in the same time.

### Matched camera measurements

Headed Chrome, NVIDIA T1200 Laptop GPU, WebGL2. Each sample spans at least 10 seconds after warmup. Frame times include browser pacing. GPU queries cover the whole draw including presentation. The scores compare the same frame at 0.70 s. Local evidence in the game workspace lives in `prototypes/astra-game/captures/205/` under `compare.jpg`, `tiers.jpg` and `motion.jpg`. Six frames per tier advance nine fixed 60 Hz ticks between captures. The character remains stationary.

| Tier | /10 | Pixels | Frames | Frame p50 / p95 / p99 / max ms | GPU p50 / p95 ms | Calls / triangles |
|---|---:|---|---:|---|---|---|
| Medium | 7.4 | 1310 x 873 | 567 | 17.7 / 18.5 / 20.7 / 34.1 | 4.473 / 5.585 | 10 / 858,363 |
| Ultra | 7.6 | 1742 x 1161 | 567 | 17.7 / 18.5 / 24.1 / 47.7 | 5.806 / 5.968 | 9 / 1,668,361 |
| Cinema | 7.7 | 3840 x 2560 | 144 | 53.8 / 72.5 / 552.2 / 562.9 | 61.667 / 61.762 | 30 / 6,406,377 |

Cinema had at least two frame intervals above 500 ms. The longest GPU sample was 61.9 ms. The cause of the longer browser intervals remains open.

### What still limits the match

1. The deeper water shows sky texture but the posts lack dark, broken reflections. Check the reflection pass in isolation and separate reflected wood from the submerged shaft.
2. The rings have fewer concentric glints than the target. Compare staggered fish rises with a single splash and follow the waves through a rebound.
3. The hull has a clearer silhouette but the stern still loses contrast. Darken the inner ribs and break up the clean timber with more visible age and moss. The stones still form an even carpet.

Cinema smooths fine edges. The main gains come from the bed and surface lighting. Ultra still needs a larger visible advantage at normal viewing size.

## Round one results with the earlier defaults

**Medium 7.2/10, Cinema 7.3/10.** The clear water, moving caustics and sunken hull work in real time at 60 Hz on the T1200. Both settings fall short of the painting. The reference has a bright turquoise pool near the bank, thin glints on the rings and dark, broken reflections below the posts. Here the stones dominate the shallows and the deeper surface is almost blank. Supersampling cleans up leaf edges and thin ripples but leaves those differences intact. For a film, invest in the lighting and materials first.

![Medium with tiled caustics and the final grade](media/shallows.jpg)

![Six crops in time order, Medium above Cinema](media/shallows-motion.jpg)

The six columns sample 0.70 through 1.45 seconds at 150 ms intervals. Watch the pebble edges bend near the left bank as the first rings cross them. Bright lines slide across different stones even after the rings fade. The camera stays still. Periodic impulses simulate fish rises and small disturbances around each piling. These frames demonstrate water motion only.

The review sheet with the original artwork stays in the game workspace at `prototypes/astra-game/captures/194/review-compare.jpg`. All three panels use the same 3:2 framing. The public examples include only original renders.

### Final measurements

Real Chrome, NVIDIA T1200, WebGL2, 606 frames per tier in 10.107 seconds after warmup. Cinema rendered at twice the display dimensions with the ultra preset and a 512² patch. Chrome paced both at 60 Hz. The GPU figures describe this shot and do not establish an uncapped frame rate.

| Metric | Medium | Cinema |
|---|---:|---:|
| Pixels | 1310 × 873 | 2787 × 1858 |
| Frame p50 / p95 / p99 / max ms | 16.7 / 16.8 / 16.9 / 17.6 | 16.7 / 16.8 / 16.9 / 17.2 |
| GPU p50 / p95 ms | 4.73 / 5.44 | 6.29 / 8.09 |
| Calls / triangles | 9 / 762,265 | 9 / 762,265 |

The final scene adds varied pebbles, a folded cloak, wet timber, denser foliage, a warm grade and a small bloom kernel before ACES. The effects below were timed with that presentation pass held constant, using the paired query method described below. The tiled method has a noisy tail. The combined row is measured independently.

| Medium incremental GPU time | Median ms | p95 ms |
|---|---:|---:|
| Bent ray | 0.046 | 0.098 |
| Tiled caustics over ray | 0.029 | 0.455 |
| Jacobian over ray | 0.058 | 0.136 |
| Fine normals and GGX over tile | 0.016 | 0.061 |
| Spectral transmission and ripple highlights over fine | 0.066 | 0.131 |
| All with tile vs disabled | 0.168 | 0.247 |

Rebuilding the previous scene with this library and all optics disabled reproduced all 12 baseline JPEGs byte for byte. This controls for the changes in scenery and grade. The current example's `?off` switch retains those scene changes.

### Remaining work in order of visual impact

Costs are rough person-day estimates for this shot. Additional GPU cost needs measuring.

1. **Water and sky, 2–4 days.** Add a cloud environment and stronger dark post reflections. Tune slope-dependent highlights against it. Broad sky highlights turned into white bands in the second pass. The final directional highlights are conservative.
2. **Bed and bank, 2–3 days.** Break up the evenly distributed round stones with clustered gravel, contact shadows, warm sand and irregular rock faces. Replace the sharp leaf clusters and add moss at the waterline.
3. **Underwater light, 3–5 days.** Couple caustic direction to the simulated slopes and mask direct sun with submerged shadows. The current bright web can cross shadowed surfaces and feels detached from the rings.
4. **Refraction, 2–4 days.** A shorter projected offset keeps the gunwale continuous but weakens parallax. Try a second depth sample and a separate underwater layer for silhouettes. Budget another render pass if the extra layer proves necessary.
5. **Wreck, 2–4 days.** Add aged wood and break up the clean rails.

## Earlier baseline with 0.3.0

Run `npm run dev` and visit `/lookdev-shallows/` with `?off` for the baseline, or `/lookdev-shallows/?cinema` for the new supersampled view. Both use the same fixed camera and seeded geometry. All geometry was made for this study.

The composition is close. The light passing through the water is the largest gap. **Both settings score 5.5/10** in this first comparison. Supersampling smooths the silhouettes but leaves the bed looking nearly stationary. Six frames sampled 150 ms apart show weak bands near the bank. The bright moving network of light on the reference stones is missing.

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

### Earlier T1200 results before the final scene pass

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
