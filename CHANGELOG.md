# Changelog

## 0.3.0 (2026-12-17)

- Added an opt-in ripple field for WebGL2 and native WebGPU (TSL compute) with whole-texel tracking, moving discs, splash impulses, shore and obstacle reflection, and a radial transition to far wakes. See [Interactive water](docs/interactive.md) for current limits.
- Added optional asynchronous ripple sampling for CPU height queries and floaters on both backends.
- Splash impulses produce a train of widening, fading rings. Surface gradients bend the reflected light and the view of the bed. Broken foam stays near steep crests.
- Reflected ripples from narrow posts and rocks can be subtle, especially under sun glitter.
- Added Duckling Cove at /demos/wade/ with steering, click splashes, a moving raft and controls for ripples, lighting and renderer.

## 0.2.0 (unreleased)

- Added `cozywater/webgpu` for native three.js WebGPURenderer. The TSL surface includes swell, ripples, rain rings, depth colour, submerged objects, lighting, planar reflections and a wake field. WebGL2 remains the default.
- Added `water.applyShore()` for wet sand, foam and wave run-up on opaque node materials.
- Shared presets, flow, shore baking, queries, buoyancy and wake history between renderers.
- Added renderer switches and fallback notices in all three demos, paired image comparisons, native smoke checks and per-pass GPU benchmarks.

## 0.1.0 (unreleased)

- Extracted CozyRaft's WebGL2 water kit and Astra shoreline work into a standalone three.js package.
- Added pond, lake, river and sea presets, four quality levels, host lighting, reflection and depth passes, procedural beds, shoreline waves, foam and wake interactions.
- Added height and flow queries, buoyancy, asynchronous distance fields, compressed map I/O and optional GUI controls.
