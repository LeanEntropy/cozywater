# From a checkout to a floating box

Use Node 24, npm and a browser with WebGL2. Start in the root of the CozyWater checkout. No textures, accounts or game files are needed.

```sh
npm ci
npm run build
npm run dev
```

Open the URL that Vite prints to reach **Pond**, or append `pond-floating-box/` to that URL. A wooden crate should move in a small ellipse around the centre of the water. Drag to orbit, scroll to zoom, and click **Pause** to inspect the reflection. Switch to High and back to Medium. Reset view returns to the opening camera. Stop the server with Ctrl+C.

Try changing `calm: 0.72` to `calm: 0.3` in [the pond](../examples/pond-floating-box/main.ts). The crate should pitch more. Changes to the package itself require another build. If package resolution fails on first launch, check that `packages/water/dist/index.js` exists.

## Use the local package in another app

CozyWater is not on npm yet. Install the package from the GitHub release:

```sh
npm install three@0.187.0 https://github.com/LeanEntropy/cozywater/releases/download/v0.4.0/cozywater-0.4.0.tgz
```

Or build it yourself. After the build above, run `npm pack --workspace cozywater` at the root. It writes `cozywater-0.4.0.tgz` there. Copy the archive into your app and run the following in the app.

```sh
npm install three@0.187.0 ./cozywater-0.4.0.tgz
```

The package ships ES modules and declarations. TypeScript users can install matching `@types/three` as a dev dependency. Keep one copy of three.js in the bundle. In linked workspaces, [the examples](../tools/examples.mjs) use Vite's `resolve.dedupe` for this. Two copies break light and texture type checks.

## Minimal scene

Put this in a browser module served by your bundler. The canvas uses a fixed size to keep the example short.

```js
import * as T from "three";
import { Water, Floater } from "cozywater";

const renderer = new T.WebGLRenderer();
renderer.setSize(800, 450);
document.body.append(renderer.domElement);
const scene = new T.Scene();
scene.background = new T.Color(0x89bed5);
const sun = new T.DirectionalLight(0xffdea7, 2.35);
sun.position.set(10, 10, -18);
scene.add(sun, new T.HemisphereLight(0xd1e7ff, 0xffdaa3, 1.95));
const camera = new T.PerspectiveCamera(43, 800 / 450, 0.08, 320);
camera.position.set(1, 3.6, 7);
camera.lookAt(0, 0, 0);

const water = new Water({
  renderer, scene, camera, bounds: { size: 128 }, preset: "pond",
  quality: "medium", wake: { window: 32 }
});
await water.ready;
water.setPreset({ calm: 0.72, swell: 1, swellDepth: 4 });
const box = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ color: 0xb96625 }));
scene.add(box);
const float = new Floater(water, { points: "quad", radius: 0.5, tilt: 1, ease: 0.22 });
const wake = water.addWakeSource({ object: box, footprint: "box", radius: 0.5, halfLength: 0.5 });
let last = performance.now(), t = 0;
renderer.setAnimationLoop(now => {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  t += dt;
  const x = 2 * Math.sin(t), z = Math.cos(t);
  float.update({ x, z }, 0, dt);
  box.position.set(x, float.y, z);
  box.rotation.set(float.pitch, 0, float.roll, "YXZ");
  water.update(dt);
  renderer.render(scene, camera);
});
```

The constructor adds the surface to the scene. Wait for the maps before sampling. Update camera controls and moving objects first, then call `water.update(dt)` once before the main render. Pass seconds. For a resizable canvas update camera aspect, projection and renderer size, then call `await water.setQuality("medium")` to resize the mirror. See [stage.ts](../examples/stage.ts) for the High depth buffer and a complete resize handler.

On teardown stop the animation loop with `renderer.setAnimationLoop(null)`, call `wake.remove()` and `water.dispose()`, then dispose the box geometry, material and renderer if you own them.

Next try [the lake shore](shore.md), [a flowing river](../examples/river/main.ts) or the [API reference](api/README.md).
