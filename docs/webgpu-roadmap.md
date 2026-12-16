# WebGPU roadmap

CozyWater 0.1.0 uses WebGL2 through three.js WebGLRenderer. A WebGPU backend is planned for 0.2.0. No WebGPU implementation or benchmark ships here.

## Planned order

1. Reuse the preset, flow, shore distance, buoyancy and sampling code. Keep metres, seconds and the public query results consistent across backends.
2. Port the surface and reflection camera, then the wake field, opaque depth contacts and bank material integration. Compare the pond, lake and river at fixed times and camera positions after each step.
3. Define an alternative to GLSL injection and onBeforeCompile for WebGPU materials. Hosts using custom shaders should keep their current WebGL2 path until that interface is tested.
4. Compare CPU samples with rendered depth, swell and shoreline phase. Check tier switches, resource cleanup, shader startup and frame costs on named hardware. Report timing gaps where timestamp queries are unavailable.

The existing WebGL2 numbers apply only to the [measured setup](demo-performance.md).
