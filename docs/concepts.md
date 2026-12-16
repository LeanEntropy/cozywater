# How the water works

## Calm and motion

`calm` is a dial from 0 (windy) to 1 (still). It changes ripple coverage, reflection distortion and blur, sun glitter and swell gain together. Start at 0.82 for a quiet lake. Use `calmRange` and `calmPeriod` to cycle around that value. Ripples change reflected light. Swell changes height, so set a positive `swell` when a floating object should bob. The pond example enables this explicitly.

## The water map and CPU samples

Work in metres on the XZ plane with Y up. `bounds: { size: 128 }` centres a square at the origin. For an offset rectangle use `{ x0, z0, sizeX, sizeZ }`. The map stores depth up to 8 m in red, normalized flow components in green and blue, and sun visibility in alpha. The separate [shore field](shore.md) drives the breaking waves.

The CPU reads the same quantized map as the shader and evaluates the same swell near the camera. This lets the host query the water without a GPU readback. Distant waves fade in the shader only. After `await water.ready`, call `water.sample(x, z)`. A null body means dry ground. The other fields are height, depth and velocity in m/s along X and Z.

```js
const v = water.sample(x, z);
if (v.body !== null) {
  x += v.flowX * dt;
  z += v.flowZ * dt;
}
```

For a uniform current set `flowSpeed` and `flowDirDeg` (0 points along +X, 90 along +Z). For bends, return a pair of velocities from `shore.flow(x, z)`. Each component must fit within ±`flowScale`, which defaults to 2 m/s on the Water facade. See [the spline example](../examples/river/main.ts).

`addBody` takes a [WaterBody](api/index/interfaces/WaterBody.md). Give every body a unique ID and priority. The default body uses "water" and 0. The highest priority wet body wins. Depth and flow are baked, while speed and swell amplitude stay live. Each additional body adds a surface draw.

## Buoyancy and wakes

[Floater](api/index/classes/Floater.md) probes four points around a centre. Pass a surface with `heightAt(x, z)` and options including the probe radius. Call `update({ x, z }, yaw)` in radians and read `y`, `pitch` and `roll`. The host owns horizontal motion. Dry probes fall back to the centre or previous height.

The wake field is a local texture around the camera or a tracked hull. A source can follow a three.js object or supply a world-space pose. Explicit velocities avoid spikes when a drifting object wraps upstream.

```js
const handle = water.addWakeSource({
  id: "log", footprint: "box", radius: 0.24, halfLength: 1.3,
  pose: () => ({ x, z, yaw, vx, vz })
});
// When the log leaves the scene
handle.remove();
```

The source accepts `object` instead of `pose`, an optional strength, and `reserved: true` to reserve a slot. Use a circle for round objects. One texture footprint with positive `span` can centre the field on a hull. Set `wake.window` in metres and `wake.maxSources` to limit concurrent sources. For static objects use `addObstacle`. See [the example helpers](../examples/props.ts).

## Lighting and reflections

Each update reads the brightest visible directional light, hemisphere and ambient lights, scene background colour and fog. Update these first when animating a day cycle. To override one channel, call `water.setEnvironment({ fogColor: new T.Color(0xc4d2db) })`. A custom sky can supply the complete linear [WaterEnv](api/index/interfaces/WaterEnv.md) through `water.setLighting(env)`. Call `water.setEnvironment("auto")` to clear overrides.

The mirror renders layer 0 by default. Restrict `reflection.layers` to omit expensive small objects. Use `onBegin` and `onEnd` for temporary sky changes. Set `reflection: false` or `wake: false` at construction to omit that pass.

## Integration tools

Use `water.debugState()` for the active quality, map width, source list and clock. The optional `addWaterGui(gui, water)` export from `cozywater/debug` accepts an existing lil-gui instance. Dispose the returned folder with `destroy()`.

For custom WebGL2 materials, `water.extend(hook, glsl, uniforms)` inserts code at `"beforeColor"`, `"foam"` or `"afterColor"`. Missing or ambiguous markers throw. Check [the shader](../packages/water/src/webgl2/waterMaterial.ts) before relying on local variables. Hosts that already schedule passes can use [WaterRenderer](api/index/classes/WaterRenderer.md) directly as in [the adoption guide](adoption.md).
