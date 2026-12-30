# Cozywater

Stylized, cozy water for [three.js](https://threejs.org), on WebGL2 and WebGPU (TSL): waves that run up the beach, foam around rocks, soft reflections, boat wakes and foam trails, tides, floating objects and river currents.

[Live demos](https://leanentropy.github.io/cozywater/) · [Getting started](https://github.com/LeanEntropy/cozywater/blob/main/docs/getting-started.md) · [Guide](https://github.com/LeanEntropy/cozywater/blob/main/docs/concepts.md) · [API](https://github.com/LeanEntropy/cozywater/blob/main/docs/api/README.md) · [Changelog](https://github.com/LeanEntropy/cozywater/blob/main/CHANGELOG.md)

[![A moored raft rocks beside the pines as waves slide over the beach](https://raw.githubusercontent.com/LeanEntropy/cozywater/main/docs/media/hero.gif)](https://leanentropy.github.io/cozywater/island/)

## Install

```sh
npm install cozywater three
```

`three` is a peer dependency, r187 or later and below r200. TypeScript users also need `@types/three`.

## Use

```js
import { Water } from "cozywater"; // or "cozywater/webgpu" with a WebGPURenderer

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

The [project page](https://github.com/LeanEntropy/cozywater#readme) shows floating objects, wakes, foam trails for up to four boats, shores, a changing water level and ripples around solid objects.

MIT licensed.
