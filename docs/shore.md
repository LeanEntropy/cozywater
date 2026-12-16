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

## Two distances

Depth measures the vertical gap from the water level to the bed. Signed shore distance measures horizontal distance to the wet/dry boundary. Positive values are wet. The distance field is encoded over −4 to 28 m. Inspect `water.depthAt(x, z)` and `water.shoreDistanceAt(x, z)` independently when tuning the shelf.

The engine samples the height function on the host and sends the mask to an inline worker for the distance transform. A browser content policy that blocks blob workers needs a compatible `shore.worker` factory. The [bake API](api/bake/README.md) also accepts a mesh or mesh array, a supplied distance grid or a baked map URL. Mesh sampling uses the highest projected triangle. Vertical faces have no projected area. Explicit terrain resolution is metres per sample, so 0.5 means two samples per metre. Use integer sample counts on both axes.

For a supplied SDF, provide `sdf`, `width`, `height` and an increasing `range`. Float values are metres. Bytes span the given range. A supplied field uses a 1:1 depth approximation. Choose a height function if the profile of the submerged bed matters.

## What moves

Bands crowd together as they approach the bank. Oblique incidence offsets their arrival along the shore. Variation changes timing and breaks up crests. The longer set period groups waves into quieter and stronger runs. The colour ramp separates the thin sheet, shallow shelf and deep water.

The terrain material draws the run-up, broken lace, residue and drying sand. Call `applySwash` on the bank material before compiling it. For a custom shader, merge the uniforms returned by `terrainSwashChunk()`, prepend its vertex and fragment definitions and call `cwSwashVertex(transformed)` in local space and `cwSwashFragment(outgoingLight)` before fog. Disposal restores the original material hooks.

For each visible post or rock crossing the waterline, register its footprint with `water.addObstacle({ x, z, radius })`. This adds a timed contact ring and streak. The host supplies the geometry. For moving objects use [wake sources](concepts.md). Compare the [island](../examples/lake-shore-sdf/main.ts) with the [river](../examples/river/main.ts).
