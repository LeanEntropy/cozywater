<h1 align="center">🌊 Cozywater</h1>

<p align="center">
  Stylized, cozy water for <a href="https://threejs.org">three.js</a>, on WebGL2 and WebGPU (TSL).<br>
  Waves that run up the beach, foam that breaks around rocks, soft reflections, wakes, floating objects and river currents.
</p>

<p align="center">
  <a href="https://github.com/LeanEntropy/cozywater/blob/main/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue?style=flat-square"></a>
  <a href="https://threejs.org"><img alt="three.js r187+" src="https://img.shields.io/badge/three.js-r187%2B-000000?style=flat-square&logo=threedotjs&logoColor=white"></a>
  <img alt="WebGL2" src="https://img.shields.io/badge/WebGL2-ready-990000?style=flat-square&logo=webgl&logoColor=white">
  <img alt="WebGPU ready" src="https://img.shields.io/badge/WebGPU-ready-blue?style=flat-square">
  <a href="https://github.com/LeanEntropy/cozywater/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/LeanEntropy/cozywater/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="https://github.com/LeanEntropy/cozywater/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/LeanEntropy/cozywater?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://www.youtube.com/watch?v=m_TD26sP0jM">Video</a> ·
  <a href="#-quick-start">Quick start</a> ·
  <a href="examples">Examples</a> ·
  <a href="docs/getting-started.md">Docs</a> ·
  <a href="docs/api/README.md">API</a> ·
  <a href="#-performance">Performance</a> ·
  <a href="#%EF%B8%8F-roadmap">Roadmap</a>
</p>

<p align="center">
  <a href="https://leanentropy.github.io/cozywater/island/"><img src="docs/media/hero.gif" alt="A moored raft rocks beside the pines as waves slide over the beach." width="100%"></a>
</p>

<p align="center"><sub>Cozywater is developed by <b>Ohad Barzilay (Civax)</b>.<br>
	Developed as part of <b>CozyRaft</b> game, which is built using the <a href="https://github.com/LeanEntropy/playdreams-harness"><b>PlayDreams harness</b></a>.</sub></p>

## 🎬 Watch the film

<p align="center">
  <a href="https://www.youtube.com/watch?v=m_TD26sP0jM"><img src="https://img.youtube.com/vi/m_TD26sP0jM/maxresdefault.jpg" alt="Cozywater film, Tarn to Tide: a rubber duck drifts from a dawn lake to a lantern-lit beach (YouTube)" width="80%"></a><br>
  <sub>▶️ <a href="https://www.youtube.com/watch?v=m_TD26sP0jM"><b>Cozywater: Tarn to Tide</b></a> on YouTube</sub>
</p>

## ✨ Features

**🏖️ Shore**
- **Wave after wave.** Crests travel toward the bank, slow and crowd together as they shoal, then break into whitewater. Floating objects ride them.
- Waves **run up the beach** as a thin, see-through sheet of water, then drain back, and the next bore runs over the last one's backwash.
- **Broken foam lace** rides the leading edge and leaves a fading line behind.
- **Wet sand** darkens where the water reached and dries between sets.
- **Never in lockstep.** Every stretch of shore has its own timing, wave sets and broken crests, so the whole beach never breaks at once.
- **Foam rings** form around rocks, posts and anything floating.
- **Tides, locks and floods.** `water.setLevel(1.2, { over: 20 })` raises the water smoothly, and everything that floats goes with it.

**🌊 Surface**
- Four presets, `pond`, `lake`, `river` and `sea`, with smooth blending between them.
- **Wind raises real waves** and small ripples that re-form as they run downwind. No wind, calm water.
- Colour that follows depth: aqua shallows, turquoise shelf, deep blue water.
- Procedural lakebed and riverbed. No textures to download.

**🪞 Light**
- Planar reflections with soft, stylized ripples (not a mirror).
- Follows your scene's sun, sky, fog, tone mapping and time of day automatically, or set it yourself with `water.setLighting()`.

**🚣 Motion**
- **Wakes** behind boats and boxes, with optional [interactive ripples](docs/interactive.md), splashes and bow waves on WebGL2 and WebGPU.
- **Foam trails** behind up to four fast boats at once. The white ribbons follow each boat through its turns, then break up and fade.
- **Solid objects answer the waves.** Posts, rocks and blocks send out ripples that start in the object's shape and round out as they spread. Bigger waves make bigger ripples, still water makes none.
- **Slow floating objects** can make soft bow ripples with the interactive ripple patch. See `bowRipples` in [the example props](examples/props.ts), used by [the floating box](examples/pond-floating-box/main.ts).
- **Buoyancy:** `Floater` tilts and bobs objects on the same swell the shader draws.
- **Currents:** height and flow queries on the CPU, so a log drifts with the river you see.

**⚙️ Practical**
- Low, Medium and High quality tiers, switchable at runtime.
- Shoreline distance fields are built in a worker, so loading doesn't stall.
- ES modules with TypeScript declarations. One peer dependency: `three`.

## Demos

[Open the gallery](https://leanentropy.github.io/cozywater/) or pick a scene to try it in WebGL2 or WebGPU.

### Tarn to Tide

The flagship demos follow a rubber duck from a misty mountain tarn through glassy shallows to a golden beach. Paddle with W/S and A/D, or press Play film. Best on WebGPU, with a WebGL2 fallback.

| [![Dawn Tarn](docs/media/demo-tarn-lake.jpg)<br>Dawn Tarn](https://leanentropy.github.io/cozywater/demos/tarn/lake/) | [![Glass Shallows](docs/media/demo-tarn-shallows.jpg)<br>Glass Shallows](https://leanentropy.github.io/cozywater/demos/tarn/shallows/) | [![Golden Beach](docs/media/demo-tarn-beach.jpg)<br>Golden Beach](https://leanentropy.github.io/cozywater/demos/tarn/beach/) |
|:---:|:---:|:---:|

### More scenes

| [![Pine Island](docs/media/demo-island.jpg)<br>Pine Island](https://leanentropy.github.io/cozywater/island/) | [![Duckling Cove](docs/media/demo-wade.jpg)<br>Duckling Cove](https://leanentropy.github.io/cozywater/demos/wade/) | [![Hello Water](docs/media/demo-hello-water.jpg)<br>Hello Water](https://leanentropy.github.io/cozywater/hello-water/) |
|:---:|:---:|:---:|
| [![The floating box](docs/media/demo-pond-floating-box.jpg)<br>The floating box](https://leanentropy.github.io/cozywater/pond-floating-box/) | [![Island shallows](docs/media/demo-lake-shore-sdf.jpg)<br>Island shallows](https://leanentropy.github.io/cozywater/lake-shore-sdf/) | [![Following the current](docs/media/demo-river.jpg)<br>Following the current](https://leanentropy.github.io/cozywater/river/) |
| [![Hexa Block](docs/media/demo-walls.jpg)<br>Hexa Block](https://leanentropy.github.io/cozywater/walls/) | [![Fast boat](docs/media/demo-boat.jpg)<br>Fast boat](https://leanentropy.github.io/cozywater/boat/) | [![Powerboat race](docs/media/demo-race.jpg)<br>Powerboat race](https://leanentropy.github.io/cozywater/race/) |
| [![Night wake](docs/media/demo-night-wake.jpg)<br>Night wake](https://leanentropy.github.io/cozywater/night-wake/) | [![Spilled cargo](docs/media/demo-spilled-cargo.jpg)<br>Spilled cargo](https://leanentropy.github.io/cozywater/spilled-cargo/) | [![Tide](docs/media/demo-tide.jpg)<br>Tide](https://leanentropy.github.io/cozywater/tide/) |
| [![Dry boat](docs/media/demo-dry-boat.jpg)<br>Dry boat](https://leanentropy.github.io/cozywater/dry-boat/) | | |

## 📸 Examples

<table>
  <tr>
    <td width="50%"><a href="examples/pond-floating-box/main.ts"><img src="docs/media/pond.jpg" alt="A wooden crate floating on rippled green water with sun glints"></a><br><b>Floating box.</b> Four buoyancy probes tilt the crate. Soft ripples sweep back from its corners as it moves.</td>
    <td width="50%"><a href="examples/lake-shore-sdf/main.ts"><img src="docs/media/shore.jpg" alt="A sandy island in turquoise shallows with posts and a floating crate"></a><br><b>Island shallows.</b> Run-up, foam rings around posts and rocks, and wet sand drying.</td>
  </tr>
  <tr>
    <td width="50%"><a href="examples/river/main.ts"><img src="docs/media/river.jpg" alt="A river winding between sandy banks with a drifting log and white foam at the edges"></a><br><b>Following the current.</b> A log drifts with the same flow the surface shows.</td>
    <td width="50%"><a href="docs/media/island.mp4"><img src="docs/media/hero.gif" alt="A tethered raft beside Pine Island"></a><br><b>In motion.</b> Watch the floating crate in Island Shallows (<a href="docs/media/island.mp4">MP4</a>).</td>
  </tr>
</table>

Run them locally:

```sh
npm ci
npm run build
npm run dev
```

## 📦 Install

```sh
npm install cozywater three
```

The same package is attached to every [GitHub release](https://github.com/LeanEntropy/cozywater/releases). To build it from the release tag, use Node 24:

```sh
git clone --depth 1 --branch v0.4.4 https://github.com/LeanEntropy/cozywater.git
cd cozywater
npm ci
npm run build -w cozywater
npm pack --workspace cozywater
```

This writes `cozywater-0.4.4.tgz` to the `cozywater` folder. Copy it into your game's folder and run there:

```sh
npm install three ./cozywater-0.4.4.tgz
```

See [Getting started](docs/getting-started.md) for a first scene.

`three` is a peer dependency (r187 or later, below r200).

## 🚀 Quick start

Explore [Hello Water](examples/hello-water/main.ts) for a runnable example with orbit controls and two lighting presets.

```js
import { Water } from "cozywater";

// renderer, scene and camera are your usual three.js objects
const water = new Water({ renderer, scene, camera, bounds: { size: 128 }, preset: "lake" });
await water.ready;

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.max(0, (now - last) / 1000);
  last = now;
  water.update(dt);
  renderer.render(scene, camera);
});
```

Make something float:

```js
import { Floater } from "cozywater";

const float = new Floater(water, { points: "quad", radius: 0.5, tilt: 1, ease: 0.22 });
water.addWakeSource({ object: boat, footprint: "box", radius: 0.5, halfLength: 1 });

// in the animation loop, before water.update(dt)
float.update(boat.position, boat.rotation.y, dt);
boat.position.y = float.y;
boat.rotation.set(float.pitch, boat.rotation.y, float.roll, "YXZ");
```

Leave a white foam trail behind a fast boat. Use this in place of the wake source above. The foam starts at 1.8 m/s and is gone after about two seconds:

```js
water.addWakeSource({ object: boat, footprint: "box", radius: 0.7, halfLength: 1.9, foamTrail: true });
```

Up to four boats can have one. Speeds, lifetime and strength are options. See [the foam trail settings](docs/concepts.md#foam-trail-of-a-fast-boat).

Add interactive ripples around the player (0.3.0)

```js
if (water.enableInteractive({ size: 30, follow: () => boat.position })) {
  water.addDisturber({ position: () => boat.position, radius: 0.6, strength: 0.08 });
  water.splash(boat.position, 0.15, 0.4);
}
```

Let waves lap at solid objects (`reflect` sets the strength, 0 to 1, and `ringLife` how long each ripple lives and how far it gets, 0.1 to 1):

```js
water.addObstacle({ x: 2, z: 0, radius: 0.3, reflect: 0.5 }); // a round post or rock
water.addObstacle({ x: -4, z: 1, halfWidth: 1, halfLength: 2, yaw: 0.4, reflect: 0.5 }); // a box
const block = water.addObstacle({ x: 0, z: -8, outline: [[-3, -2], [3, -2], [0, 3]], reflect: 0.5 });
block.remove(); // when it leaves the water
```

Raise or lower the water. This needs open water or a `heightmap` or `mesh` shore, see [moving the water level](docs/shore.md#moving-the-water-level):

```js
await water.setLevel(1.2, { over: 20 }); // rises to 1.2 m in 20 seconds
```

Change the mood:

```js
water.setPreset("river", { blend: 4 });   // fade to a river look over 4 seconds
```

Call `water.dispose()` when you tear the scene down.

### Using WebGPU

Import from `cozywater/webgpu` (see [the WebGPU guide](docs/webgpu-roadmap.md)); it needs a native WebGPU adapter. Every demo has a button to switch between WebGL2 and WebGPU. Keep the update loop above.

```js
import { WebGPURenderer } from "three/webgpu";
import { Water } from "cozywater/webgpu";

const renderer = new WebGPURenderer();
await renderer.init();
if (!renderer.backend.isWebGPUBackend) throw new Error("Native WebGPU required");
const water = new Water({ renderer, scene, camera, bounds: { size: 128 }, preset: "lake" });
await water.ready;
```

## 📚 Documentation

| Guide | What it covers |
|:--|:--|
| [Getting started](docs/getting-started.md) | From a checkout to a floating box in a few minutes |
| [Concepts](docs/concepts.md) | Calm, water maps, queries, buoyancy, wakes and lighting |
| [Shore guide](docs/shore.md) | Connecting terrain, run-up, foam and obstacles |
| [Presets and quality](docs/presets.md) | The four looks and the render tiers |
| [API reference](docs/api/README.md) | `cozywater`, `cozywater/bake` and `cozywater/debug` |
| [Adoption](docs/adoption.md) | How CozyRaft uses it, and how to verify a swap |
| [WebGPU guide](docs/webgpu-roadmap.md) | Using the WebGPU (TSL) backend |

## ✅ Compatibility

| | |
|:--|:--|
| WebGL2 | ✅ Supported |
| WebGPU | ✅ Supported via `cozywater/webgpu` (native adapter) |
| three.js | ✅ r187 to r199 |
| Desktop browsers | ✅ Tested in Chrome and Edge. The WebGPU examples also run in Firefox 162 on Windows. Other WebGL2 browsers should work but are untested |
| Mobile | ⚠️ Untested. Use the `low` tier |

## ⚡ Performance

Measured on an **NVIDIA T1200 Laptop GPU** (driver 610.60, Chrome 158, 1920×1080), using GPU timer queries over warm runs of at least 10 seconds. Times are the water's own GPU cost per frame, median / p95.

| Scene | Low | Medium | High |
|:--|--:|--:|--:|
| Pond (WebGL2) | 2.51 / 5.68 ms | 3.74 / 6.14 ms | 4.38 / 6.94 ms |
| Lake shore (WebGL2) | 2.29 / 4.70 ms | 2.84 / 5.11 ms | 4.02 / 5.71 ms |
| River (WebGL2) | 2.66 / 4.45 ms | 1.94 / 4.51 ms | 3.63 / 5.44 ms |
| Pond (WebGPU) | 1.31 / 4.06 ms | 3.01 / 3.87 ms | 4.39 / 5.18 ms |
| Lake shore (WebGPU) | 1.77 / 3.01 ms | 2.62 / 3.47 ms | 3.01 / 3.60 ms |
| River (WebGPU) | 1.11 / 2.10 ms | 2.29 / 2.36 ms | 2.36 / 2.42 ms |
| **CozyRaft (full game)** | **1.30 / 3.14 ms** | **1.67 / 2.99 ms** | **4.39 / 6.17 ms** |
| Submerged objects, added surface cost in CozyRaft | +0.12 / +0.37 ms | +0.25 to +0.33 / +0.20 to +0.36 ms | +0.03 to +0.34 / +0.22 ms |

Every scene held **60 fps** on every tier. The demos cost more than the game because the water fills the whole screen at a close camera.

The full breakdown (surface, reflections, wake, draw calls, triangles, frame times and shader startup) and how to reproduce it are in [docs/demo-performance.md](docs/demo-performance.md). Run it yourself with `npm run bench -- --tier=medium --out=results`.

| [Duckling Cove](docs/interactive.md) with ripples, T1200 water GPU median / p95 | Low (manual override) | Medium | High |
|:--|--:|--:|--:|
| WebGL2 | 3.75 / 6.14 ms | 2.31 / 6.23 ms | 3.89 / 5.85 ms |
| WebGPU | 1.25 / 2.29 ms | 2.16 / 3.15 ms | 2.36 / 2.62 ms |

## ⚠️ Known limitations

- WebGPU needs a native adapter; without one, use the WebGL2 entry.
- The shore run-up is drawn in your terrain's shader. You connect it through the [shore guide](docs/shore.md), so custom terrain materials need the documented hook.
- The benchmark runner is tuned for the reference GPU above.

## 🗺️ Roadmap

- [x] WebGL2 renderer with pond, lake, river and sea presets
- [x] Shore run-up, foam lace, wet sand and natural wave timing
- [x] Wakes, buoyancy and flow queries
- [x] Host lighting and time-of-day sync
- [x] Objects visible below the surface in clear water
- [x] npm release (0.4.3)
- [x] WebGPU backend with TSL (0.2.0)
- [x] Interactive water near the player on WebGL2 and WebGPU (0.3.0)
- [x] Live demo page
- [x] Wind waves, travelling surf and re-forming ripples (0.3.3, 0.3.4)
- [x] Tarn to Tide flagship demos (0.3.4)
- [x] Ripples around solid objects and foam that the waves carry (0.4.0)
- [x] Smooth wakes through turns and a foam trail for fast boats (0.4.1)
- [x] Foam trails for up to four boats, exact shorelines and a changing water level (0.4.4)

## 🛠️ Development

```sh
npm ci
npm run build   # package and examples
npm test        # lint, type checks and unit tests
npm run docs    # regenerate the API reference
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [changelog](CHANGELOG.md).

## 🙏 Credits

- Built for and extracted from **CozyRaft**, a cozy raft game by Ohad Barzilay (Civax).
- The shore look is inspired by the stylized beaches of cozy diorama games.
- The planar reflection camera and oblique clipping follow three.js's `Reflector` (MIT).
- The travelling surf is an independent implementation of ideas from [Sierra Water](https://patch.gg/rehan/sierra-water) (MIT). No Sierra Water code is included. See [NOTICE](NOTICE).
- All textures and scenery in the examples are generated in code. See [NOTICE](NOTICE).

## 📄 License

[MIT](LICENSE) © 2026 Ohad Barzilay (Civax)
