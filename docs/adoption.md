# Adopting CozyWater in an existing game

CozyRaft uses a packed copy inside the game so a checkout can build independently. Small apps can use [Water](api/index/classes/Water.md) directly. The game uses the lower-level renderer to preserve its own schedule for reflections, wake updates and the main scene.

## Test the archive

From the engine checkout, after `npm ci`, run the following with a path to a local npm project you intend to update.

```sh
node tools/vendor-to.mjs ../my-game
```

The [tool](../tools/vendor-to.mjs) builds the workspace, packs the library, copies it into the host's `vendor/`, installs the archive with lifecycle scripts disabled, checks npm's SHA-512 integrity and writes `vendor/cozywater.sha256`. It changes the host manifest and lockfile. Review both with the archive and stamp. Keep the archive available for clean installs. After a registry release, the host can replace the file dependency with the matching package version and rerun the same checks.

## Keep the boundary small

- Keep world coordinates, terrain sampling, obstacle placements, moving poses, time and light selection in the host. Pass data to the water package. Share one three.js instance.
- Use `cozywater/bake` to generate maps with the same bounds, water level and flow scale the host queries. Check wet and dry samples at known positions before connecting motion.
- Use the package for the surface, reflections, shore bands, contact rings, swash, wet sand and wake field. Attach the swash shader to terrain. Use named hooks for custom fog or reflected lamps.
- Choose one render path. The facade schedules offscreen passes in `update`. A custom renderer adapter owns that order itself.
- Keep debugging tools in the host's development entry. Clean up handles and materials when unloading a scene.

## Verify a swap

Capture the same cameras, clock, lighting and moving objects before and after the swap. Include a shallow bank, a rock, a post, a moving hull and open water. Compare a sequence to catch changes in phase. CozyRaft allows at most 1% of pixels to change by more than 2/255. Check buoyancy, currents, tier changes and disposal too.

Repeat warm measurements on the same hardware. Compare whole-frame cadence and water GPU queries separately. The extraction tolerance was 0.1 ms on the combined median of the timed passes. The [benchmark](demo-performance.md) describes which work can be isolated.
