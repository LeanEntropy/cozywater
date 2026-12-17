import { tiers, Water } from "cozywater";
import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { build, floor, posts, walker } from "./scene";

const params = new URLSearchParams(location.search);
const cinema = params.has("cinema");
const renderer = new T.WebGLRenderer({ powerPreference: "high-performance" });
document.body.append(renderer.domElement);
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.info.autoReset = false;
const scene = new T.Scene();
scene.background = new T.Color("#5d9ed4");
scene.fog = new T.FogExp2("#bfdeed", 0.011);
const camera = new T.PerspectiveCamera(36, 1.5, 0.08, 120);
camera.position.set(0, 7, 9);
camera.lookAt(0, 0, 0);
const light = new T.DirectionalLight("#fff0c9", 3.2);
light.position.set(5, 7, -8);
light.castShadow = true;
light.shadow.mapSize.setScalar(cinema ? 4096 : 2048);
Object.assign(light.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 30 });
light.shadow.camera.updateProjectionMatrix();
light.shadow.normalBias = 0.012;
scene.add(light, new T.HemisphereLight("#bbddff", "#ffe5ae", 1.35));
scene.traverse((obj) => {
  if (obj instanceof T.Light) obj.layers.enable(3);
});
build(scene);
const water = new Water({
  scene,
  camera,
  renderer,
  bounds: { size: 64 },
  quality: cinema ? "ultra" : "medium",
  preset: "pond",
  optics: params.has("off")
    ? {}
    : {
        bentRay: true,
        ...(params.has("ray") ? {} : { caustics: params.has("jacobian") ? "jacobian" : "tile" }),
        fineGlitter: !params.has("ray") && !params.has("focus"),
        spectral: !params.has("ray") && !params.has("focus") && !params.has("fine"),
      },
  shore: {
    source: { heightmap: (x, z) => floor(x, z) - 0.35 },
    ramp: { sheet: "#6adab5", shallow: "#099bac", deep: "#002753", shelf: 1.3 },
  },
  reflection: { layers: [3] },
});
await water.ready;
water.setPreset({
  calm: 0.742,
  glitter: 0.045,
  deep: params.has("off") ? "#003557" : "#005487",
  shallow: "#00aca0",
  absorb: 0.54,
  shoreFoam: 0,
  wakeFoam: 0,
});
water.enableInteractive({
  size: 14,
  resolution: cinema ? 512 : 192,
  follow: () => ({ x: 0, z: 0 }),
});
for (const [x, z] of posts) water.addObstacle({ x, z, radius: 0.24 });
const buffer = new T.WebGLRenderTarget(1, 1, { stencilBuffer: true, type: T.HalfFloatType });
const present = new FullScreenQuad(new T.MeshBasicMaterial({ map: buffer.texture }));
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
function resize() {
  const h = Math.round(Math.min(innerHeight, innerWidth / 1.5) * (cinema ? 2 : tiers.medium.scale));
  renderer.setSize(Math.round(h * 1.5), h, false);
  buffer.setSize(renderer.domElement.width, h);
}
resize();
window.addEventListener("resize", resize);
let time = 0;
function draw(dt: number) {
  renderer.info.reset();
  for (const [i, [x, z]] of [walker, ...posts].entries()) {
    const period = i ? 2.7 : 1.18;
    if ((time + i * 0.46) % period < dt)
      water.splash({ x: x + (i ? 0.31 : 0), z }, i ? 0.14 : 0.25, 0.32);
  }
  time += dt;
  water.update(dt);
  renderer.setRenderTarget(buffer);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  present.render(renderer);
}
if (params.has("probe"))
  Object.assign(window, { shallows: { renderer, draw, material: water.mesh.material } });
else {
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    draw(Math.min(0.05, (now - last) / 1000));
    last = now;
  });
}
