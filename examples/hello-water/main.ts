import { Water } from "cozywater";
import { WebGLRenderer } from "three";
import { addSky } from "../sky";
import { prepare } from "../stage";

// The shared stage sets up a three.js renderer, orbit camera and controls.
const host = await prepare(
  "Hello Water",
  "Drag to orbit · Scroll to zoom · Follow the sunlight across the waves",
  [0, 1.5, 10],
  [0, 0, 0],
);
const { scene, camera, renderer, tier, sun, golden } = host;

// Water reads the directional light and fog from the scene every frame.
sun.position.set(5, golden ? 2 : 2.9, -20);
const sky = addSky(scene, camera, sun, golden);

// Both backends accept the same lake settings. Only load WebGPU on request.
const options = { scene, camera, bounds: { size: 128 }, preset: "lake" as const, quality: tier };
const water =
  renderer instanceof WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;
water.setPreset({ calm: 0.38, swell: 0.5 });

// connect handles resizing and calls water.update(dt) before rendering.
const { start, controls } = await host.connect(water);
controls.addEventListener("change", () => sky.position.copy(camera.position));
start();
