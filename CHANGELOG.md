# Changelog

## 0.4.4 (2026-12-30)

- Faster water that looks the same. Height queries on the CPU return exactly the same numbers in less time: in Node, `heightAt` takes about a third less on open sea, 19% less on a lake and 26% less on a river. `Floater` updates are faster too. WebGL2 skips the wake pass while nothing makes a wake, which saves 0.04 ms per frame on an RTX 3070 Laptop GPU on High. WebGPU no longer reads the foam texture where no foam shows, or the spark texture of a glowing wake when `glowColor` is black. On the same GPU the two save 0.02 to 0.11 ms per frame together, depending on the scene. See [the measurements](docs/demo-performance.md#changes-since-043-on-an-rtx-3070).
- New: up to four boats can have a foam trail at the same time, on WebGL2 and WebGPU. A second to fourth `foamTrail: true` works, and a fifth one throws. Where trails cross, the stronger foam shows, so crossings do not get brighter. The first boat added with `reserved: true`, or else the first one added, is the main boat: its waves bend with its path, as the only boat's did before, and it keeps a reserved wake slot. The other boats have foam along their path and a short, straight wave. With two or more boats the foam map takes 22 MB instead of 6 MB. With one boat the water looks and costs the same as before. See [several boats](docs/concepts.md#several-boats).
- A more exact shoreline. With a heightmap or mesh shore the distance to the shore now starts where the ground really meets the water, between two samples of the map. Before, it was off by up to half a sample. On an even beach at one sample per metre the error near the shore falls from as much as 0.5 m to about 0.05 m, so foam and run-up follow the sand more closely and lose their steps. On rough ground the gain is smaller. Walls, steps and supplied distance grids stay as they were. Drawing costs the same. Baking takes nearly twice as long, mostly in the worker: about 9 instead of 5 ms for 128 x 128 samples, 100 instead of 60 ms for 512 x 512.
- New: a water level that changes while the game runs, for tides, dams, locks and floods, on WebGL2 and WebGPU. `await water.setLevel(1.2, { over: 20 })` moves the water there in 20 seconds. `setLevel(tide(t))` can also be called in every frame. The surface, shoreline, shore waves, foam, mirror, obstacles, `Floater` and all height queries change in the same frame. `water.level` is the level right now. It needs a heightmap or mesh shore, or open water. A level that never changes costs nothing. See [Moving the water level](docs/shore.md#moving-the-water-level).
- New: `await water.rebake()` reads the ground again after the terrain was edited. The old shore stays on screen until the new one is ready.
- Fixed: scenes with a shore stayed blank in Firefox on WebGPU, because Firefox rejected the shader of the wet sand. They now draw, and the picture in Chrome stays the same.
- Fixed: a boat with a foam trail that was moved to another place in one step left a streak of foam in between, unless its pose gave `vx` and `vz`. Its trail now starts again at the new place.
- Fixed: on WebGPU old foam stayed in the map of a boat's trail when the host had turned `renderer.autoClear` off.
- Fixed: shallow water on WebGPU is as bright as on WebGL2. The strip along a gentle beach, up to about 0.45 m deep, was drawn too dark and a dull green on every tier, also in earlier releases. The shader left out the last step of the WebGL2 version, which divides the thin water's colour by its opacity. Expect brighter, more turquoise shallows in games on WebGPU. Water away from a shore stays the same, and so does WebGL2. On an RTX 3070 Laptop GPU on High the fix adds 0.01 to 0.04 ms to a frame.
- New in the guide: how to keep the water out of an open boat with an invisible lid. It needs no setting in the library. See [open boats](docs/concepts.md#open-boats-without-water-inside).
- Five new examples. Powerboat race: one to four fast boats on two crossing loops. Night wake: a slow boat that leaves glowing water behind it. Spilled cargo: up to 300 floating crates, barrels and planks. Tide: a small harbour where the tide leaves a rowing boat on the sand and lifts it off again. Dry boat: an open rowing boat whose floor stays dry. In Fast boat and Powerboat race the boats raise their bow with speed and lean into turns.
- Upgrading from 0.4.3: shorelines from a heightmap or mesh move a little, by up to about half a sample of the map. In the Golden Beach demo that is about half a metre. A pre-baked file keeps its old shoreline until you bake it again, with a `sample` that returns a negative depth on dry land. A custom `shore.worker` built for an older version still works. A boat whose speed is measured from its movement counts as moved to another place when one step is longer than 1 m plus 40 m/s, and its foam trail starts again.
- Known limits: all of a water has one level. Water bodies from `addBody` keep theirs, and `rebake` does not touch them.

## 0.4.3 (2026-12-28)

- Cozywater is on npm: `npm install cozywater three`. The code is the same as in 0.4.2.

## 0.4.2 (2026-12-28)

- Ripples round boxes and outlines now fade sooner and closer to the object, about one ring at a time. New: `ringLife` on `addObstacle`, 0.1 to 1, sets how long each ring lives and how far it gets. It defaults to 0.35 for boxes and outlines. `ringLife: 1` brings back the rings of 0.4.1. Round posts and rocks look as before and take the setting too. The Hexa Block example has controls for it.
- The foam trail of a fast boat now starts at the tip of the bow, on WebGL2 and WebGPU. A thin, slightly broken line of foam follows each side of the hull and widens into the ribbon behind the boat. It uses the speeds and strength of the trail, and `halfLength` now sets where it starts. Behind the stern the trail is unchanged.

## 0.4.1 (2026-12-28)

- Smoother wakes through turns and crossings. The wake of a reserved source no longer breaks into pieces with hard edges where its path bends or crosses itself, on WebGL2 and WebGPU. Each stretch of the path now lays its own waves and hands over to the next at one shared line, and waves that meet add up. A boat that reverses ends one wake at the turning point and starts another. Turns look different by design: the water inside a tight turn is calmer, crossings are livelier, and after long tight circling the oldest wake ends sooner. Straight wakes are unchanged. `debugState().trail` can now reach 48.
- The smoother wake costs more in turns on WebGL2. On an RTX 3070 Laptop GPU its pass went from 0.04 to 0.09 ms in tight circles and rose by 13% on a straight course, and a whole frame took about 3% longer. On WebGPU the change is close to the measuring noise.
- New: a white foam trail for fast boats, on WebGL2 and WebGPU. `foamTrail: true` on `addWakeSource` draws a ribbon of foam from each side of the hull and churned water behind the engine. The foam starts at 1.8 m/s, reaches full strength at 4.4 m/s, breaks into flecks and is gone after about two seconds. `foamTrail: { startSpeed, fullSpeed, lifetime, strength }` changes that. It is off by default, and water without it is drawn as before. At 1920 x 1080 on High it adds 0.2 to 0.4 ms to a frame on the same GPU. See [the settings](docs/concepts.md#foam-trail-of-a-fast-boat).
- New example, Fast boat: a motor boat on a course with straights, tight turns, a figure eight and a stop, with controls for its speed and the foam trail.
- Known limits: a boat that reverses can still leave faint creases in the water. One source at a time can have a foam trail, and a second one throws. The trail is at most about 60 m long.

## 0.4.0 (2026-12-28)

- Water laps at solid objects. `water.addObstacle` also takes a box (`halfWidth`, `halfLength`) or an `outline`, with `x`, `z`, `yaw` and `reflect` for the strength, and returns a handle with `remove()`. The waves that reach the object set the size of it all: still water stays still, calm water makes small ripples close to the sides, and larger waves send out higher rings with foam, shaped like the outline at first and round further out. In rougher water, wind waves and swell also come back off the object. Height queries return the same surface. A circle with `reflect` gets the lapping and the rings too. Meshes and circles without it work as before, and water without such an object is unchanged.
- Beach foam now carries over from wave to wave, on WebGL2 and WebGPU from Medium up. Foam is born on the breaking crest and at the climbing run-up front only. The water then carries it up the sand and back while it collapses from fresh foam into a thinner residue. The water surface and the sand share one foam map, so the foam crosses the waterline in one piece. It is dense on the crest and at the leading edge of the wash, and a new procedural texture opens it behind them into a web of fine, joined strands that turn translucent as they fade, instead of separate dots. The foam takes the light of the sky and the sun and has a slight relief. Calm water keeps its present shoreline: the lake, pond and river presets do not run the pass. `shore.foam.carry: false` turns it off and `QualitySettings.foamMap` sets the resolution. Low is unchanged and no height query changes. `boreSpeed` in `cozywater/bake` exposes the speed of the sheet.
- Foam on the beach wash no longer appears out of nowhere, on every tier and on WebGL2 and WebGPU. This fixes a bug in 0.3.4: a white patch of foam that swept sideways along the wave nearest the sand. A new bore's foam line starts from nothing at the waterline, grows as the front runs up the sand and only fades from there, where before a band a metre or two wide switched on at full strength in one frame and ended in a straight cut. The line also keeps its width and strength through the turn of the run-up, and each bore carries its own bubbles, so a new bore no longer shifts the bubbles of the one before it. `boreFoam` in `cozywater/bake` exposes the function.
- High and Ultra no longer draw object contact foam on the sand under shallow water. The depth test took a flat beach for an object up to several metres out and changed with the view. Objects that stand clear of the bed keep their foam line.
- `Floater.update` and `QuadFloater.update` accept an optional elapsed time `dt` in seconds as the last argument. With it, `ease` applies per 1/60 s instead of per call, so objects settle at the same speed at any frame rate. A `dt` of 0 changes nothing, and a negative or non-finite value throws. Calls without `dt` behave as before.
- The hardware checks accept `--gpu=<name>` to run on a machine without the reference NVIDIA T1200.
- New example, Hexa Block. The island, cove, shallows and lake scenes turn on the ripples at their posts and rocks.
- Upgrading from 0.3.4: beaches with enough wind or swell look different from Medium up, and `carry: false` turns off the new carried foam only. A complete object typed as `QualitySettings` needs the new `foamMap` field. Boxes, outlines and `reflect` need `Water`: a bare `WaterRenderer` throws for them and does not draw the carried foam.
- NOTICE credits Dave Hoskins' "Hash without Sine" (MIT), which the rain rings use.

## 0.3.4 (2026-12-19)

- Shores get wave after wave instead of one swash rising and falling in place. Separate crests travel toward the bank on WebGL2 and WebGPU, slow and crowd together as they shoal, break into whitewater where the depth can no longer carry them and flatten to nothing at the waterline. The surface really rises over each crest and `sample`, `heightAt` and `normalAt` return the same heights, so floating objects ride the incoming waves. Each crest then runs up the sand as a foam bore and drains back for longer than one wave period, so the next bore runs over the previous backwash with a brighter foam line where they meet. Wave groups and a per-wave variation give every wave and every run-up its own height. The run-up stays height-limited and nothing moves without wind or distant swell. `waveBands.amplitude` now sets the crest height (about 5 cm per 0.35 at full forcing).
- Breaking whitewater follows the waves, independent of the `foam.waterline` setting.
- Small ripples now re-form instead of sliding as one fixed texture, on WebGL2 and WebGPU. Each ripple layer runs downwind at the phase speed of its own wavelength (about 0.74 and 0.40 m/s at the default `rippleScale`) and re-forms every few wave periods. Lamp glints and the `fineGlitter` detail follow these live ripples, where before they came from a texture that barely moved, so lamp reflections break into glints that change from frame to frame. Without wind the fine detail fades out. This is shading only, so CPU heights do not change.
- `surfWave`, `runUp`, `boreFront`, `surfClock` and `boreEnergy` in `cozywater/bake` expose the CPU twin. `WaterBody.surfAt` carries surf heights for custom bodies. `shoreWave` now returns the new arrival clock, the newest crest's energy and the furthest run-up of the last three bores. `shoreAt` takes an optional channel. `node tools/parity.mjs` checks surf height, slope, whitewater and run-up against GLSL.
- The surf is an independent implementation of ideas from Sierra Water (MIT, Copyright (c) 2026 Rehan and Sierra Water contributors). See NOTICE.
- New flagship demos, Tarn to Tide: Dawn Tarn, Glass Shallows and Golden Beach follow a rubber duck from a misty mountain tarn to a surf beach at dusk, on WebGPU with a WebGL2 fallback. Paddle freely or play the film. Every raft, log and duck shares one vessel wiring for nine-point buoyancy, bow ripples and wake, and each scene's wind drives its waves and ripples, and in Dawn Tarn the valley grass too. The gallery and README link them.
- Duckling Cove: afloat, the duckling now bobs, pitches and rolls on the waves with `Floater` and leaves a wake from its motion. The shallows study no longer throws on a first frame timestamp that precedes its start time.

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
