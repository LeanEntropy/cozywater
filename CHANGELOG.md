# Changelog

## 0.3.3 (2026-12-18)

- Wind raises real waves. Six sines from 0.8 to 6.2 m long displace the surface on WebGL2 and WebGPU, and `sample`, `heightAt` and `normalAt` return the same heights. Floating hulls heave, pitch and roll on the waves shown and their waterline moves. Height follows wind and fetch: about 3 cm of significant amplitude on the lake preset and none without wind. The new look value `windWaves` scales it and 0 restores the flat sheet. `windWaveHeight`, `windShelter`, `windWaveAmplitude` and `presetWindWaves` expose the function. `WaterBody.windWaves` carries it for custom bodies.
- The surface grid is much finer near the camera so it can carry these waves and the interactive ripples. `QualitySettings.grid` sets its segments: 128, 192, 256 and 288 from Low to Ultra. `WaterRenderer.setGrid` changes it for hosts that drive the renderer directly. Those hosts pass `wind` to `setSurface` and add `windWaves` to their query body to get the waves.
- Ripple heights for buoyancy now cover a 4 m square around the follow point instead of 16 texels (0.94 m on a 30 m patch at 512 texels).
- The shallows study no longer fires timed splashes with no visible cause.

## 0.3.2 (2026-12-18, released together with 0.3.3)

- Rain rings on both renderers catch the sky above the refracted bed and fade before their cell boundaries.

- Optional `optics.lamps` adds ripple highlights from selected point lights on WebGL2 and WebGPU. Choose unobstructed sources as the glints have no shadow test.

- On exposed beaches, the wet film reflects grazing sunlight as it drains. Set shore foam rings above 1 to wrap surf around obstacles on both renderers.

- WebGL2 and WebGPU fade depth-based contact foam over shallow sand while retaining obstacle rings. Exposed shores show a broader foam front and a darker drying mark.

- Both renderers accept `optics.causticStrength` to scale focused sunlight (default 1).

- Wind, fetch and distant swell now drive shore height, cadence, foam and buoyancy on both backends. Pine Island demonstrates an exposed windy shore.

- Duckling Cove controls now describe steering the duckling.

- Shorelines and river riffles break into rounded bubble clusters on WebGL2 and WebGPU. Foam gathers at the moving run-up edge and fades inside the retreating front.
- Terrain with swash now shows through shallow water. The incoming shore crest starts the run-up, with vertical reach limited by wave amplitude and bank slope on both renderers.

## 0.3.1 (2026-12-17)

- Replaced the web of foam around floating boxes with soft bubbles that follow the waterline on WebGL2 and WebGPU. The contact edge stays visible inside the interactive patch.
- Box wakes follow motion relative to the current. The footprint follows the object's heading even when drifting sideways. Slow mooring swings produce faint, short rings and foam trails fade when travel stops.
- Box sources using a custom pose can supply optional world height (`Pose.y`) for bobbing rings. Object sources sample it automatically.

## 0.3.0 (2026-12-17)

- Added an opt-in ripple field for WebGL2 and native WebGPU (TSL compute) with whole-texel tracking, moving discs, splash impulses, shore and obstacle reflection, and a radial transition to far wakes. See [Interactive water](docs/interactive.md) for current limits.
- Added optional asynchronous ripple sampling for CPU height queries and floaters on both backends.
- Splash impulses produce a train of widening, fading rings. Surface gradients bend the reflected light and the view of the bed. Broken foam stays near steep crests.
- Reflected ripples from narrow posts and rocks can be subtle, especially under sun glitter.
- Added Duckling Cove at /demos/wade/ with steering, click splashes, a moving raft and controls for ripples, lighting and renderer.

## 0.2.0

- Added `cozywater/webgpu` for native three.js WebGPURenderer. The TSL surface includes swell, ripples, rain rings, depth colour, submerged objects, lighting, planar reflections and a wake field. WebGL2 remains the default.
- Added `water.applyShore()` for wet sand, foam and wave run-up on opaque node materials.
- Shared presets, flow, shore baking, queries, buoyancy and wake history between renderers.
- Added renderer switches and fallback notices in all three demos, paired image comparisons, native smoke checks and per-pass GPU benchmarks.

## 0.1.0

- Extracted CozyRaft's WebGL2 water kit and Astra shoreline work into a standalone three.js package.
- Added pond, lake, river and sea presets, four quality levels, host lighting, reflection and depth passes, procedural beds, shoreline waves, foam and wake interactions.
- Added height and flow queries, buoyancy, asynchronous distance fields, compressed map I/O and optional GUI controls.
