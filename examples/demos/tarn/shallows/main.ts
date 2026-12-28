import { Water, type WaterOptions } from "cozywater";
import * as T from "three";
import { build, posts } from "../../../lookdev-shallows/scene";
import { stage } from "../stage";
import { ripplePatch, vesselOf } from "../vessel";
import { coveBed, crossing, sandCover } from "./crossing";

const params = new URLSearchParams(location.search);
const { renderer, scene, camera, gpu, play, quality } = await stage(params);
camera.position.set(0, 7, 9);
camera.lookAt(0, 0, 0);
scene.background = new T.Color("#5d9ed4");
scene.fog = new T.FogExp2("#bfdeed", 0.011);
const sun = new T.DirectionalLight("#fff0c9", 3.2);
sun.position.set(6, 8, -6);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(4096);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, far: 32 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias = 0.012;
scene.add(sun.target, sun, new T.HemisphereLight("#bbddff", "#ffe5ae", 1.85));
scene.traverse((o) => {
  if (o instanceof T.Light) o.layers.enable(3);
});
const pilings = [...posts, [7.2, -1.35], [7.25, 0.31], [7.4, -4.25], [7.9, -6.9], [5.75, -6.9]];
const bank: Record<"mesh" | "stones" | "wreck", T.Mesh> = build(
  scene,
  true,
  {
    clouds: !gpu,
    posts: pilings,
    weathered: true,
  },
  coveBed,
  sandCover,
  8,
);
if (gpu) {
  const { MeshStandardNodeMaterial } = await import("three/webgpu");
  const { positionGeometry: p, vec3, mix, smoothstep } = await import("three/tsl");
  // Mirror-only sky, matching the GLSL lookdev dome in world direction.
  const { MeshBasicNodeMaterial } = await import("three/webgpu");
  const { cameraPosition, vec2, fract, floor, dot } = await import("three/tsl");
  const sky = new MeshBasicNodeMaterial({ side: T.BackSide, depthWrite: false, fog: false });
  sky.positionNode = p.add(cameraPosition);
  const ray = p.normalize();
  const uv = ray.xz.div(ray.y.max(0.1)).mul(3.2);
  function hash(v: typeof uv) {
    const q = fract(v.xyx.mul(vec3(0.1031, 0.103, 0.0973)));
    const h = q.add(dot(q, q.yzx.add(33.33)));
    return fract(h.x.add(h.y).mul(h.z));
  }
  function noise(v: typeof uv) {
    const i = floor(v);
    const a = fract(v);
    const f = a.mul(a).mul(a.mul(-2).add(3));
    return mix(
      mix(hash(i), hash(i.add(vec2(1, 0))), f.x),
      mix(hash(i.add(vec2(0, 1))), hash(i.add(1)), f.x),
      f.y,
    );
  }
  const cloud = noise(uv)
    .add(noise(uv.mul(2.3)).mul(0.46))
    .add(noise(uv.mul(5.6)).mul(0.21))
    .add(noise(uv.mul(13)).mul(0.09));
  const light = smoothstep(0.98, 1.36, cloud).mul(smoothstep(0.39, 0.6, ray.y).oneMinus());
  sky.colorNode = mix(vec3(0.088, 0.28, 0.54), vec3(1.6, 1.75, 1.9), light);
  const dome = new T.Mesh(new T.SphereGeometry(72, 32, 16), sky);
  dome.layers.set(3);
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  scene.add(dome);
  const grain = p.x
    .mul(82)
    .add(p.z.mul(45).sin())
    .sin()
    .mul(p.y.mul(65).add(p.z.mul(81)).cos());
  const surface = grain.mul(0.21).add(0.89);
  const bankMat = new MeshStandardNodeMaterial({ vertexColors: true });
  const wet = mix(0.038, 1, smoothstep(0.03, 0.54, p.y.add(p.x.mul(42).sin().mul(0.04))));
  bankMat.colorNode = vec3(
    surface.mul(p.x.greaterThan(4).select(wet, mix(0.21, 1, smoothstep(-0.04, 0.53, p.y)))),
  );
  bank.mesh.material = bankMat;
  const pebble = new MeshStandardNodeMaterial();
  const fleck = p.x
    .mul(6)
    .add(p.z.mul(9).sin())
    .sin()
    .add(p.y.mul(8).sub(p.z.mul(5)).cos());
  pebble.colorNode = mix(
    vec3(mix(0.16, 1.18, smoothstep(-0.35, 0.92, p.y))),
    vec3(0.23, 0.34, 0.09),
    smoothstep(1.35, 2, fleck).mul(smoothstep(0.2, 0.7, p.y)),
  );
  bank.stones.material = pebble;
  const timber = new MeshStandardNodeMaterial({ vertexColors: true });
  timber.colorNode = vec3(
    surface.mul(p.z.mul(155).add(p.y.mul(76)).add(p.x.mul(4).sin()).sin().mul(0.16).add(0.54)).mul(
      smoothstep(0.32, 0.42, p.y)
        .mul(0.72)
        .add(0.65)
        .add(smoothstep(0.09, 0.14, p.y).mul(0.34)),
    ),
  );
  bank.wreck.material = timber;
}
const options = {
  scene,
  camera,
  bounds: { size: 64 },
  quality,
  preset: "pond",
  optics: {
    bentRay: true,
    caustics: "tile",
    causticStrength: 0.29,
    fineGlitter: true,
    spectral: true,
  },
  shore: {
    source: { heightmap: (x: number, z: number) => coveBed(x, z) - 0.35 },
    ramp: { sheet: "#6adab5", shallow: "#099bac", deep: "#002753", shelf: 1.3 },
  },
  reflection: { layers: [3] },
} satisfies Omit<WaterOptions, "renderer">;
const water =
  renderer instanceof T.WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;
water.setPreset({
  calm: 0.779,
  // A sea breeze reaches the ford: low waves the raft and the posts can feel.
  windWaves: 2,
  reflection: 3.2,
  glitter: 0.012,
  deep: "#00457c",
  shallow: "#00c3b6",
  absorb: 0.32,
  shoreFoam: 0,
  wakeFoam: 0.85,
});
const { advance, raft } = crossing(scene, camera, water, pilings);
// The raft meets the water exactly as it does on Dawn Tarn.
ripplePatch(water, () => raft.position, [vesselOf(raft)]);
if (!params.has("noPosts"))
  for (const [x, z] of pilings) water.addObstacle({ x, z, radius: 0.24, reflect: 0.5 });
const ray = new T.Raycaster();
const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
// Only a deliberate left click splashes, never a look drag.
renderer.domElement.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || document.pointerLockElement) return;
  ray.setFromCamera(
    new T.Vector2((2 * e.clientX) / innerWidth - 1, 1 - (2 * e.clientY) / innerHeight),
    camera,
  );
  const point = ray.ray.intersectPlane(plane, new T.Vector3());
  if (point) water.splash(point, 0.29, 0.19);
});

play((dt) => {
  advance(dt);
  const t = T.MathUtils.smoothstep(raft.position.z, 0, 9);
  sun.target.position.z = t * 7;
  sun.position.set(6 - t * 3, 8 + t * 4, -6 + t * 10);
  water.update(dt);
});
