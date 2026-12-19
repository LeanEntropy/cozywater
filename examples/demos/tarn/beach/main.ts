import { Water, type WaterOptions } from "cozywater";
import * as T from "three";
import { bank } from "../../../props";
import { stage } from "../stage";
import { ripplePatch } from "../vessel";
import { paddle } from "./paddle";
import { goldenSky, headland, height } from "./shore";

const params = new URLSearchParams(location.search);
const { scene, camera, renderer, play, quality } = await stage(params);
camera.fov = 40;
camera.updateProjectionMatrix();
scene.background = new T.Color("#ffb677");
scene.fog = new T.FogExp2("#ffbd89", 0.012);
const dir = new T.Vector3(0.307, 0.078, -1).normalize();
const { sky, sunset } = goldenSky(scene, dir);
const sun = new T.DirectionalLight("#ffce80", 6);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(4096);
Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, far: 90 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.radius = 5;
sun.shadow.normalBias = 0.008;
const fill = new T.HemisphereLight("#dde7ff", "#d6a589", 1.85);
scene.add(sun, sun.target, fill);
sun.layers.enable(3);
fill.layers.enable(3);
const lamps: T.PointLight[] = [];
// An open beach: no boulders in the surf, no stones on the sand.
const boulders: number[][] = [];
const { advance, launch, duck } = paddle(scene, camera, lamps, boulders, params.has("lowCamera"));
advance(0);
function light() {
  sky.position.copy(camera.position);
  sun.target.position.set(0, 0, camera.position.z - 10);
  sun.position.copy(sun.target.position).addScaledVector(dir, 40);
}
light();
const options = {
  scene,
  camera,
  bounds: { size: 80 },
  quality,
  preset: "sea",
  optics: { bentRay: true, caustics: "tile", fineGlitter: true, spectral: true, lamps },
  shore: {
    source: { heightmap: height },
    foam: { rings: 2, erosion: 0.73 },
    ramp: { sheet: "#e7bd84", shallow: "#219594", deep: "#084968", shelf: 2 },
  },
  reflection: { layers: [3] },
} satisfies Omit<WaterOptions, "renderer">;
const water =
  renderer instanceof T.WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;
water.setPreset({
  wind: 0.82,
  windDirDeg: 165,
  // The swell carries this shore. Half the wind chop keeps the sun path whole.
  windWaves: 0.5,
  shelter: 0.08,
  reflection: 0.23,
  glitter: 3.8,
  swellDepth: 0.85,
  absorb: 1.15,
  shallow: "#159098",
  deep: "#006581",
  // Keep foam on the advancing film. A strong open-water lip leaves a
  // second stationary line behind it on this shallow beach.
  shoreFoam: 0.16,
  shore: { amplitude: 1.1, run: 1.14, setPeriod: 14 },
});
// The ripple patch travels with the floating duck.
ripplePatch(water, () => duck.position, [launch(water)]);
const { terrain } = await bank(scene, water, height, 640, () => false);
// Tile seeded fine grains in the same UVs used by the refracting swash.
const grain = new Uint8Array(512 * 512 * 4);
const rand = T.MathUtils.seededRandom;
rand(716);
for (let i = 0; i < grain.length; i += 4) {
  const v = 150 + rand() * 105;
  grain[i] = grain[i + 1] = grain[i + 2] = v;
  grain[i + 3] = 255;
}
const tile = new T.DataTexture(grain, 512, 512);
tile.wrapS = tile.wrapT = T.RepeatWrapping;
tile.repeat.setScalar(48);
tile.generateMipmaps = true;
tile.minFilter = T.LinearMipmapLinearFilter;
tile.magFilter = T.LinearFilter;
tile.anisotropy = 8;
tile.needsUpdate = true;
terrain.material.map = tile;
// The water material owns the moving tide mark. Rain also soaks the
// exposed sand and the wet grains catch the actual point lights.
terrain.material.roughnessMap = tile;
terrain.material.bumpMap = tile;
terrain.material.bumpScale = 0.0005;
headland(scene);
const amber = scene.fog.color.clone(),
  violet = new T.Color("#736987");
const daylight = fill.color.clone(),
  night = new T.Color("#8095ec");
const ground = fill.groundColor.clone(),
  shade = new T.Color("#615789");
const fog = scene.fog;
// Seed a volume around the shore and wrap each streak in world space.
rand(390);
const drops = Array.from({ length: 4200 }, () => [
  rand() * 32 - 14,
  rand() * 12,
  rand() * 60 - 37,
  0.07 + 0.12 * rand(),
]);
const lines = new T.BufferGeometry();
const coords = new T.BufferAttribute(new Float32Array(drops.length * 6), 3);
lines.setAttribute("position", coords);
const rain = new T.LineSegments(
  lines,
  new T.LineBasicMaterial({ color: 0xacc6ed, transparent: true, depthWrite: false, opacity: 0 }),
);
rain.frustumCulled = false;
rain.name = "Beach rain";
scene.add(rain);
function rainfall(t: number, gain: number) {
  rain.material.opacity = 0.135 * gain;
  terrain.material.roughness = 1 - 0.66 * gain;
  terrain.material.color.setScalar(1 - 0.58 * gain);
  if (!gain) return;
  for (const [i, [x, y, z, length]] of drops.entries()) {
    const h = 12 - ((y + t * 8) % 12);
    coords.setXYZ(2 * i, x + h * 0.054, h, z);
    coords.setXYZ(2 * i + 1, x + (h + length) * 0.054, h + length, z);
  }
  coords.needsUpdate = true;
}
let progress = 0,
  rainTime = 0;
play((dt) => {
  const { lit, distance, film } = advance(dt);
  // The film restarts from daylight; free play keeps the furthest dusk reached.
  progress = film ? distance : Math.max(progress, distance);
  const dusk = T.MathUtils.smootherstep(progress, 12, 29);
  dir.set(0.307, 0.078 - 0.119 * dusk, -1).normalize();
  sunset(dusk);
  fog.density = 0.012 + 0.009 * dusk;
  fog.color.lerpColors(amber, violet, dusk);
  fill.color.lerpColors(daylight, night, dusk);
  fill.groundColor.lerpColors(ground, shade, dusk);
  fill.intensity = 1.85 - 0.58 * dusk;
  sun.intensity = 6 * (1 - T.MathUtils.smoothstep(dusk, 0.1, 0.7));
  water.look.reflection = 0.23 + 1.12 * dusk;
  rainTime = lit === 5 ? rainTime + dt : 0;
  water.look.rain = T.MathUtils.smoothstep(rainTime, 0, 3);
  rainfall(rainTime, water.look.rain);
  light();
  water.update(dt);
});
