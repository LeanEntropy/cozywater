# Making a bank that gets wet

Use the same ground height for the visible terrain and the water map. A mismatch can leave foam floating away from a rock or swash running up a dry slope. This example assumes the renderer, scene and perspective camera from [Getting started](getting-started.md).

```js
function island(x, z) {
  return (5 - Math.hypot(x + 3, z + 5)) * 0.22;
}
const water = new Water({
  renderer, scene, camera, preset: "lake", level: 0, bounds: { size: 128 },
  shore: {
    source: { heightmap: island },
    waveBands: { period: 3.4, reach: 8 },
    incidence: 1, variation: 1, setPeriod: 29,
    swash: { height: 0.9, lace: true },
    foam: { waterline: 1, rings: 0.62, streaks: 1 },
    ramp: { sheet: "#96dacf", shallow: "#39aaad", deep: "#144d73", shelf: 2.5 }
  }
});
await water.ready;
const geometry = new T.PlaneGeometry(32, 32, 160, 160).rotateX(-Math.PI / 2);
const p = geometry.attributes.position;
for (let i = 0; i < p.count; i++) p.setY(i, island(p.getX(i), p.getZ(i)));
geometry.computeVertexNormals();
const sand = new T.MeshStandardMaterial({ color: 0xe6b679 });
water.applySwash(sand);
scene.add(new T.Mesh(geometry, sand));
```

## WebGPU terrain

With a native WebGPU renderer, import `Water` from `cozywater/webgpu` and `* as T` from `three/webgpu`. Use the same island, options and geometry above. Replace the last three lines with the following.

```ts
const sand = new T.MeshStandardNodeMaterial({ color: 0xe6b679 });
water.applyShore(sand);
scene.add(new T.Mesh(geometry, sand));
```

Call `applyShore` once per bank material before rendering. Use a dedicated opaque material per water body. The hook uses world positions, so the height function must include any terrain transforms. It blends the sheet over the lit ground in `setupOutput` before the material applies fog. A standard colour map adds refracted grain. A custom `outputNode` that replaces the shaded result can bypass the effect. The host owns the geometry, material and colour map. Disposing the water restores the material hooks.

Call `water.update(dt)` before rendering. The bank and surface use the same wave train, distance field and lighting. Each crest reaches the waterline as a foam bore, runs up the sand and drains back for longer than one wave period, so the next bore runs over the previous backwash. The foam line starts from nothing as a bore reaches the waterline, grows while the front runs and only fades after the turn. From Medium up, breaking waves also leave foam behind, see [Foam the water carries](#foam-the-water-carries). Each run-up leaves a dark tide mark that fades as the sand dries. Set `shore.swash.lace` to `false` to remove the bubbly edge and residue while keeping the sheet. Set `shore.swash` to `false` to leave the terrain untouched.

## Two distances

Depth measures the vertical gap from the water level to the bed. Signed shore distance measures horizontal distance to the wet/dry boundary. Positive values are wet. The distance field is encoded over −4 to 28 m. Inspect `water.depthAt(x, z)` and `water.shoreDistanceAt(x, z)` independently when tuning the shelf.

The engine samples the height function on the host and sends the mask to an inline worker for the distance transform. A browser content policy that blocks blob workers needs a compatible `shore.worker` factory. The [bake API](api/bake/README.md) also accepts a mesh or mesh array, a supplied distance grid or a baked map URL. Mesh sampling uses the highest projected triangle. Vertical faces have no projected area. Explicit terrain resolution is metres per sample, so 0.5 means two samples per metre. Use integer sample counts on both axes.

The waterline lies between the samples of the map: where the ground is even, the depth and slope around it give its place to a few centimetres. At a wall, a step or a sharp bend the samples cannot tell, and the shore stays halfway between the wet and the dry one. For a baked map, let the function you pass to `bakeWaterMaps` return a negative depth above the water to get the same waterline. With 0 there, the shore stays on the samples.

For a supplied SDF, provide `sdf`, `width`, `height` and an increasing `range`. Float values are metres. Bytes span the given range. A supplied field uses a 1:1 depth approximation. Choose a height function if the profile of the submerged bed matters.

## Moving the water level

```ts
await water.setLevel(water.level);            // while loading: prepare, optional
await water.setLevel(1.2, { over: 20 });      // a lock fills in 20 seconds
gate.open();

water.setLevel(0.6 * Math.sin(time / 60));    // or a tide, in every frame

digHole(terrain);
await water.rebake();                         // the ground changed
```

`setLevel` takes a height in metres. With `over` the water moves there at an even pace, in seconds of the time you pass to `update`. Without it, the level changes in one step. The promise resolves when the water has arrived, or when a later call takes over. `water.level` is the level right now. The surface, waterline, shore waves, foam, mirror, obstacles, `Floater` and height queries all change together inside `water.update(dt)`.

The depth follows the ground exactly at every level. The distance to the shore is baked in a worker, about every 10 cm of level (up to 50 cm in a fast flood) and ahead of the water, and blended in between. If the next bake is late, the water waits for it instead of showing a wrong shore, and so does the clock of `over`. The first call reads the whole ground again, a few milliseconds at a time, so call `setLevel(water.level)` during loading if the first move must start at once.

This needs a `heightmap` or `mesh` source, whose ground is known above the water too, or open water without a source. With a supplied distance grid or a baked file `setLevel` rejects. `rebake` works with every source, and also reads `flow` and `shade` again. Change the height function or mesh first, and update your own terrain geometry with it. A mesh is read in one go on the main thread. Large ones can take a moment.

All of a water has one level. A water body from `addBody` keeps its own fixed level, and `rebake` does not touch it, so two chambers of a lock cannot rise and fall apart from each other. While the level moves, the water draws one small pass the size of the shore map. At rest it draws nothing extra. The [Tide example](../examples/tide/main.ts) has a slider for the level.

## What moves

Separate crests travel toward the bank. They slow and crowd together as the water shoals, steepen and break into whitewater where the depth can no longer carry them, and flatten to nothing at the waterline. The surface really rises over each crest: `sample` and `heightAt` return the same height, so floating objects ride the incoming waves. `waveBands.amplitude` sets their height and `waveBands.reach` how far out they start. Each crest keeps its own height from offshore to the top of its run-up. Oblique incidence offsets their arrival along the shore. Variation changes timing and the height of each wave. The longer set period groups waves into quieter and stronger runs. With no wind and no distant swell there are no crests and no run-up. `surfWave`, `runUp`, `boreFront`, `boreSpeed` and `boreFoam` in `cozywater/bake` expose the CPU functions. The colour ramp separates the thin sheet, shallow shelf and deep water.

### Foam the water carries

Foam is born in two places only: on a breaking crest and at a run-up front while it climbs. A small map around the camera remembers it. Every frame the water moves that foam, forward with the crest, up the sand with the sheet and back with the backwash. Fresh foam collapses within about a third of a second into a thinner residue that lasts a second or two on water and about half a second on bare sand. The surface and the bank read the same map, so the foam crosses the waterline in one piece. It is dense on the breaking crest and at the leading edge of the wash. Behind them it opens into a web of fine strands that stay joined, turn translucent and fade before the next wave. The web moves with the water but resists stretching, so it does not smear where the run-up meets slower water. Foam is lit by `environment.bodyLight` and the sun, with a slight relief that fades with distance.

The map covers 48 m and needs wind or distant swell: below a wave forcing of 0.25 it does not run, and it is fully on at 0.5. The lake, pond and river presets stay below that and keep their quiet shoreline. `foamMap` in the [quality settings](presets.md#quality) sets its resolution, and Low goes without. Set `shore.foam.carry` to `false` to keep only the foam line at the front and the whitewater on the crests. `shore.foam: false` and `shore.swash.lace: false` still remove the foam from the surface and the sand. Foam is visual and changes no height query.

```ts
shore: { foam: { carry: false } }
```

The terrain material draws the run-up, broken lace, residue and drying sand. On WebGL2, call `applySwash` on the bank material before compiling it. For a custom shader, merge the uniforms returned by `terrainSwashChunk()`, prepend its vertex and fragment definitions and call `cwSwashVertex(transformed)` in local space and `cwSwashFragment(outgoingLight)` before fog. Disposal restores the original material hooks.

For each visible post or rock crossing the waterline, register its footprint with `water.addObstacle({ x, z, radius })`. This adds a timed contact ring and streak. The host supplies the geometry. For moving objects use [wake sources](concepts.md). Compare the [island](../examples/lake-shore-sdf/main.ts) with the [river](../examples/river/main.ts).
