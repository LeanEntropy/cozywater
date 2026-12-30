# How the water works

## Calm and motion

`calm` is a dial from 0 (windy) to 1 (still). It changes ripple coverage, reflection distortion and blur, sun glitter and swell gain together. Start at 0.82 for a quiet lake. Use `calmRange` and `calmPeriod` to cycle around that value. Ripples change reflected light. Swell changes height, so set a positive `swell` when a floating object should bob. The pond example enables this explicitly.

### Wind waves

Wind also raises real waves. A fan of six sines from 0.8 to 6.2 m long runs with `windDirDeg` and displaces the surface on both renderers. Height queries add the same function, so a hull bobs on the waves you see and its waterline moves along the planks. The significant amplitude is `0.2 * wind * fetch^0.25` metres, where wind is `1 - calm`. That gives about 3 cm on the lake preset, 1 cm on the pond and 13 cm on the sea. With no wind the surface is flat.

`windWaves` multiplies the height. Use 0 for a flat sheet with shaded ripples only. `shelter` calms the shallows under a bank by half as much as it calms the shaded ripples, and the waves fade out over the last 0.5 m of depth. Changing `windDirDeg` at run time swings the whole wave field, so blend it slowly or not at all.

The mesh must carry the waves. `QualitySettings.grid` sets the segments around the surface grid: 128, 192, 256 and 288 from Low to Ultra, for cells of 0.3 to 0.13 m at the camera that grow with distance. A wave fades from the mesh where it has fewer than five samples per crest, so short waves show near the camera only. Lighting follows the displaced waves at any distance. Height queries do not fade.

### Solid objects

Register a fixed object with vertical sides, such as a block, a pier or a post, as a box or an outline:

```js
const block = water.addObstacle({ outline: [[-2, -1], [2, -1], [0, 2]], x: 4, z: 1, yaw: 0.3 });
const pier = water.addObstacle({ x: 0, z: 8, halfWidth: 1, halfLength: 6, reflect: 0.8 });
block.remove();
```

Water then laps at the sides, and each rise and fall sends out a ring. The waves that reach the object set its size: none in still water, a faint ripple close to the sides in calm water, and higher rings with foam that travel further in larger waves. The rings keep the pace of the shore waves (`shore.period`). A ring starts with the shape of the outline, turns into a circle as it moves out and fades. Rings of neighbours join. `reflect` from 0 to 1 sets the strength of all of it, with 0.5 as the default. `ringLife` from 0.1 to 1 sets how long each ring lives, and so how far it gets. Boxes and outlines default to 0.35: about one ring at a time that fades close to the object. With 1 several rings travel out at a time, as in 0.4.1. Circles default to 1. Where the waves have more than about 5 cm of significant amplitude, wind waves and swell also come back off the object, with calmer water behind it.

Settings of the ripples:

| Name | Type | Default | Range | What it does |
|---|---|---|---|---|
| `reflect` | number | 0.5 | 0 to 1 | How high the water laps and the rings are. A circle gets rings only when you set it. |
| `ringLife` | number | 0.35 for boxes and outlines, 1 for circles | 0.1 to 1 | How long each ring lives and how far it gets. 0.35 fades close to the object, 1 is the look of 0.4.1. |

Values outside the range throw. An obstacle keeps its settings, so call `remove()` and add it again to change them.

The rings are real height: `sample`, `heightAt` and `normalAt` include them, so floating objects ride them. An outline has 3 to 64 corners in metres in either order and must not cross itself. It does not move after registration. The host draws the object. A circle such as `{ x, z, radius: 0.2, reflect: 0.5 }` laps and sends out rings as well, and keeps its contact foam. It sends no wind waves or swell back, and without `reflect` it gets no rings. See [the block example](../examples/walls/main.ts), which has controls for both settings, and where `?waves=0` to `1` sets the size of the waves.

## The water map and CPU samples

Work in metres on the XZ plane with Y up. `bounds: { size: 128 }` centres a square at the origin. For an offset rectangle use `{ x0, z0, sizeX, sizeZ }`. The map stores depth up to 8 m in red, normalized flow components in green and blue, and sun visibility in alpha. The separate [shore field](shore.md) drives the breaking waves.

The CPU reads the same quantized map as the shader and evaluates the same swell and wind waves near the camera. This lets the host query the water without a GPU readback. Distant waves fade in the shader only. After `await water.ready`, call `water.sample(x, z)`. A null body means dry ground. The other fields are height, depth and velocity in m/s along X and Z.

```js
const v = water.sample(x, z);
if (v.body !== null) {
  x += v.flowX * dt;
  z += v.flowZ * dt;
}
```

For a uniform current set `flowSpeed` and `flowDirDeg` (0 points along +X, 90 along +Z). For bends, return a pair of velocities from `shore.flow(x, z)`. Each component must fit within ±`flowScale`, which defaults to 2 m/s on the Water facade. See [the spline example](../examples/river/main.ts).

`addBody` takes a [WaterBody](api/index/interfaces/WaterBody.md). Give every body a unique ID and priority. The default body uses "water" and 0. The highest priority wet body wins. Depth and flow are baked, while speed, swell amplitude and wind waves stay live. A body without `windWaves` shares the wind of the base water. Each additional body adds a surface draw.

## Buoyancy and wakes

[Floater](api/index/classes/Floater.md) probes four points around a centre. Pass a surface with `heightAt(x, z)` and options including the probe radius. Call `update({ x, z }, yaw, dt)` with `yaw` in radians and `dt` in seconds, then read `y`, `pitch` and `roll`. With `dt`, `ease` is the fraction covered per 1/60 s, so the motion no longer depends on the frame rate. A `dt` of 0 changes nothing, and a negative or non-finite `dt` throws. Without `dt`, `ease` applies once per call. The host owns horizontal motion. Dry probes fall back to the centre or previous height.

The wake field is a local texture around the camera or a tracked hull. A source can follow a three.js object or supply a world-space pose. Explicit velocities avoid spikes when a drifting object wraps upstream.

```js
const handle = water.addWakeSource({
  id: "log", footprint: "box", radius: 0.24, halfLength: 1.3,
  pose: () => ({ x, z, yaw, vx, vz })
});
// When the log leaves the scene
handle.remove();
```

The source accepts `object` instead of `pose`, an optional strength, and `reserved: true` to reserve a slot. The first reserved source leaves a wake along the path it travelled. That wake stays continuous through turns, and where the path crosses itself the waves add up. Use a circle for round objects. One texture footprint with positive `span` can centre the field on a hull. Set `wake.window` in metres and `wake.maxSources` to limit concurrent sources. For static objects use `addObstacle`. See [the example helpers](../examples/props.ts).

### Foam trail of a fast boat

`foamTrail: true` on a wake source draws two ribbons of white foam, one from each side of the hull, and churned water behind the engine. Each ribbon starts as a thin line at the tip of the bow, follows the side of the hull and widens towards the stern. The foam breaks into flecks and is gone after about two seconds. It is drawn on WebGL2 and WebGPU and changes no height query. See [the boat example](../examples/boat/main.ts).

```js
const wake = water.addWakeSource({
  id: "boat", object: boat, footprint: "box", radius: 0.7, halfLength: 1.9,
  foamTrail: { startSpeed: 1.8, fullSpeed: 4.4, lifetime: 2.25, strength: 1 }
});
```

The values above are the defaults. Settings of `foamTrail`:

| Name | Type | Default | Range | What it does |
|---|---|---|---|---|
| `startSpeed` | number | 1.8 | 0 or more, m/s | Below this speed the boat leaves no foam. |
| `fullSpeed` | number | 4.4 | above `startSpeed`, m/s | The foam grows up to this speed and stays the same above it. |
| `lifetime` | number | 2.25 | 0.5 to 8 s | Time until the foam is gone. The trail is about as long as the boat travels in that time. |
| `strength` | number | 1 | 0 to 1 | How white and dense the foam is. |

Values outside the range throw. Settings of the wake source that shape the same trail:

| Name | Type | Default | Range | What it does |
|---|---|---|---|---|
| `radius` | number | 0.5 | half the hull's width, m | Sets the distance between the ribbons and how wide each one is. |
| `halfLength` | number | `radius` | half the hull's length, m | Shapes the bow and stern waves. The foam starts this far ahead of the source and leaves the hull this far behind it. |
| `strength` | number | 1 | 0 to 1 | Scales the waves and the foam together. A `strength` in the pose replaces it for that frame. |
| `vx`, `vz` in the pose | number | measured from the movement | m/s | The speed that `startSpeed` and `fullSpeed` compare. The current is subtracted, so a boat that drifts with it leaves no foam. |
| `reserved` | boolean | false | | Makes this the main boat, see [several boats](#several-boats). |

The look value `wakeFoam` (0.8 by default, set with `water.setPreset({ wakeFoam })`) controls the older, soft white wash and the foam at the hull, not the ribbons. The ribbon spread, the break-up and the length of the engine wash are fixed.

Starting points for other boats:

| Boat | `radius` | `startSpeed` | `fullSpeed` | `lifetime` |
|---|---|---|---|---|
| Small or slow, about 1 m long at 1.5 m/s | 0.2 | 0.6 | 1.3 | 1.5 |
| Motor boat, about 4 m long at 6 m/s | 0.7 | 1.8 | 4.4 | 2.25 |
| Large and fast, about 9 m long at 14 m/s | 1.5 | 4 | 10 | 3 |

Limits:

- The line along the hull assumes a common boat shape with a pointed bow, `radius` and `halfLength` in size, also for a textured hull. A source with `footprint: "circle"` gets an ellipse. A blunter hull covers part of the line. In reverse there is no line at the bow.
- Give `radius` and `halfLength` at the waterline, and let the bow point along the local +Z axis of `object` or the `yaw` of the pose. Otherwise the line lies beside the hull.
- Settings are read when the source is added. To change them, call `remove()` and add the source again with the same `id` in the same frame. Its trail goes on.
- The recorded path is about 60 m long, and shorter in long tight turns. A trail that would be longer fades out at its end. With the default `lifetime` that happens above about 25 m/s.
- For a textured hull, a step faster than 40 m/s counts as a teleport and clears the trail. Without `foamTrail` that limit is 12 m/s. For any other boat whose speed is measured from its movement, a step of more than 1 m plus 40 m/s does the same.
- The first source with a foam trail recompiles the water shader once. Add it while the scene loads. Later ones do not.

#### Several boats

Up to four sources can have a foam trail at the same time. A fifth one throws. In a game with more boats, choose which four have one, and use `remove()` to free a place.

```js
const boat = (object, more) => water.addWakeSource({
  object, footprint: "box", radius: 0.7, halfLength: 1.9, foamTrail: true, ...more
});
boat(player, { reserved: true });
for (const rival of rivals.slice(0, 3)) boat(rival);
```

See [the race example](../examples/race/main.ts).

- Where trails cross, the stronger foam shows. It does not add up.
- One of them is the main boat: the first one added with `reserved: true`, or else the first one added. Only its waves bend with its path, and only it keeps a wake slot whatever else is on the water. The others have foam that follows their path and a short, straight wave. Add the player's boat with `reserved: true` before the first `water.update`. While a main boat has a wake slot, a boat added later does not take over.
- If the main boat is removed, hidden or out of range, the next boat with a slot takes over, and its waves change over a quarter of a second. It stays the main boat when the first one returns.
- All trails share one map of 2048 x 2048 texels, which takes 22 MB. With one boat it is 1024 x 1024 and 6 MB, as before. Adding the second boat resizes it.
- The map covers up to 56 m. The boat nearest to the camera, or to a textured hull, is always in it. Each further boat joins while the square round all trails stays that small, and leaves above 64 m. A boat outside it has waves but no foam. Trails fade in and out over a quarter of a second.
- Foam needs a wake slot. Boats without `reserved` compete for the free ones with all other sources, so leave room in `wake.maxSources`.

### Open boats without water inside

The water is one surface, so it also shows inside an open boat whose floor lies below the waterline. An invisible lid keeps it out. The lid writes only depth, after the boat and before the water, and the water behind it is not drawn. This needs no setting in the library and works on WebGL2 and WebGPU. See [the dry boat example](../examples/dry-boat/main.ts).

```js
// lidGeometry: a surface that closes the opening, just under the rim, facing up.
const lid = new T.Mesh(lidGeometry, new T.MeshBasicMaterial({ colorWrite: false }));
lid.renderOrder = 0.5; // the boat is 0, the water 1
boat.add(lid);

const water = new Water({
  renderer, scene, camera, bounds: { size: 128 }, preset: "lake",
  reflection: {
    onBegin: () => { lid.visible = false; },
    onEnd: () => { lid.visible = true; }
  }
});
```

- Let the edge of the lid end inside the walls. A gap between lid and wall lets water through, and a lid wider than the hull cuts a hole in the water around it.
- Keep the side that faces up as the front side, and leave the material one-sided. Otherwise the lid hides water from a camera below it.
- Leave the boat's own meshes at `renderOrder` 0. Meshes above 0.5 that belong inside the boat are hidden by the lid.
- Hide the lid while the mirror is drawn, as above. This is a precaution: in our tests the reflection was the same with the lid left in.
- The water around the hull, its contact foam and the view through the water stay the same.

Limits:

- The camera must be above the lid. From lower inside the boat the water is visible again.
- Water that rises above the lid is drawn, for example when the boat leans until its rim is under water, or in a wave higher than the rim. The boat then looks flooded on that side.
- Only solid interiors work. Transparent parts behind the lid, such as a window or glass, disappear, because three.js draws them after it.
- Effects that read the scene's depth, such as ambient occlusion or depth of field, see the lid instead of the floor.

## Lighting and reflections

Each update reads the brightest visible directional light, hemisphere and ambient lights, scene background colour and fog. Update these first when animating a day cycle. To override one channel, call `water.setEnvironment({ fogColor: new T.Color(0xc4d2db) })`. A custom sky can supply the complete linear [WaterEnv](api/index/interfaces/WaterEnv.md) through `water.setLighting(env)`. Call `water.setEnvironment("auto")` to clear overrides.

The mirror renders layer 0 by default. Restrict `reflection.layers` to omit expensive small objects. Use `onBegin` and `onEnd` for temporary sky changes. Set `reflection: false` or `wake: false` at construction to omit that pass.

## Integration tools

Use `water.debugState()` for the active quality, map width, source list and clock. The optional `addWaterGui(gui, water)` export from `cozywater/debug` accepts an existing lil-gui instance. Dispose the returned folder with `destroy()`.

For custom WebGL2 materials, `water.extend(hook, glsl, uniforms)` inserts code at `"beforeColor"`, `"foam"` or `"afterColor"`. Missing or ambiguous markers throw. Check [the shader](../packages/water/src/webgl2/waterMaterial.ts) before relying on local variables. Hosts that already schedule passes can use [WaterRenderer](api/index/classes/WaterRenderer.md) directly as in [the adoption guide](adoption.md).
