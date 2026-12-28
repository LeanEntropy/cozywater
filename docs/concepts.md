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

Water then laps at the sides, and each rise and fall sends out a ring. The waves that reach the object set its size: none in still water, a faint ripple close to the sides in calm water, and higher rings with foam that travel further in larger waves. The rings keep the pace of the shore waves (`shore.period`). A ring starts with the shape of the outline, turns into a circle as it moves out and fades. Rings of neighbours join. `reflect` from 0 to 1 sets the strength of all of it, with 0.5 as the default. Where the waves have more than about 5 cm of significant amplitude, wind waves and swell also come back off the object, with calmer water behind it.

The rings are real height: `sample`, `heightAt` and `normalAt` include them, so floating objects ride them. An outline has 3 to 64 corners in metres in either order and must not cross itself. It does not move after registration. The host draws the object. A circle such as `{ x, z, radius: 0.2, reflect: 0.5 }` laps and sends out rings as well, and keeps its contact foam. It sends no wind waves or swell back, and without `reflect` it gets no rings. See [the block example](../examples/walls/main.ts), where `?waves=0` to `1` sets the size of the waves.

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

## Lighting and reflections

Each update reads the brightest visible directional light, hemisphere and ambient lights, scene background colour and fog. Update these first when animating a day cycle. To override one channel, call `water.setEnvironment({ fogColor: new T.Color(0xc4d2db) })`. A custom sky can supply the complete linear [WaterEnv](api/index/interfaces/WaterEnv.md) through `water.setLighting(env)`. Call `water.setEnvironment("auto")` to clear overrides.

The mirror renders layer 0 by default. Restrict `reflection.layers` to omit expensive small objects. Use `onBegin` and `onEnd` for temporary sky changes. Set `reflection: false` or `wake: false` at construction to omit that pass.

## Integration tools

Use `water.debugState()` for the active quality, map width, source list and clock. The optional `addWaterGui(gui, water)` export from `cozywater/debug` accepts an existing lil-gui instance. Dispose the returned folder with `destroy()`.

For custom WebGL2 materials, `water.extend(hook, glsl, uniforms)` inserts code at `"beforeColor"`, `"foam"` or `"afterColor"`. Missing or ambiguous markers throw. Check [the shader](../packages/water/src/webgl2/waterMaterial.ts) before relying on local variables. Hosts that already schedule passes can use [WaterRenderer](api/index/classes/WaterRenderer.md) directly as in [the adoption guide](adoption.md).
