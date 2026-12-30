import { Floater, Water } from "cozywater";
import * as T from "three";
import { addSky } from "../sky";
import { prepare } from "../stage";
import { BARREL, kinds, meshes, spill } from "./cargo";

// Many crates, barrels and planks on gentle waves. Each has its own Floater. A piece that floats
// freely moves with the water, so none makes a wake. ?count=10 to 300 sets how many there are.
const MOST = 300;
const eye: [number, number, number] = [3, 3.4, 11];
const host = await prepare(
  "Spilled cargo",
  "Every piece rides the same waves the water draws · Drag to orbit",
  eye,
  [0, 0.3, 0],
);
const { scene, camera, renderer, tier, sun, golden } = host;
const params = new URLSearchParams(location.search);
if (!golden) sun.position.set(-14, 12, 9);
const sky = addSky(scene, camera, sun, golden);
scene.fog = new T.FogExp2(golden ? "#ffbf88" : "#c2dfeb", 0.009);

const options = {
  scene,
  camera,
  bounds: { size: 128 },
  preset: "lake" as const,
  quality: tier,
  // No white foam round the pieces.
  shore: { foam: false as const },
};
const water =
  renderer instanceof T.WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;
water.setPreset({
  calm: 0.77,
  calmRange: 0,
  // Wind waves alone: a few metres long, they rock small pieces, and each height costs little.
  swell: 0,
  windWaves: 2,
  deep: "#0c6480",
  shallow: "#38b3a4",
  reflection: 0.4,
});

const items = spill(MOST, new T.Vector3(...eye));
const cargo = meshes(items);
scene.add(...Object.values(cargo));
const bodies = items.map((item) => {
  const { probe, tilt, ease } = kinds[item.kind];
  // Large and full pieces follow the waves later.
  const slow = item.scale * (0.75 + 0.5 * item.load);
  return {
    ...item,
    x: item.home.x,
    z: item.home.z,
    spin: item.phase,
    waited: 0,
    float: new Floater(water, {
      points: "quad",
      radius: probe * item.scale,
      tilt,
      ease: ease / slow,
    }),
  };
});
type Floating = (typeof bodies)[number];

/** Everything drifts round a wide circle (m) at a steady pace (m/s), so the view never empties. */
const DRIFT = { radius: 2.6, pace: 0.12 };
/** Water in a wave swings to and fro as well as up and down: this many metres per unit of slope. */
const SWING = 0.6;
/** How much of its way through the water a barrel rolls. It slips over the rest. */
const GRIP = 0.45;

const dummy = new T.Object3D();
dummy.rotation.order = "YXZ";
function place(body: Floating, time: number, dt: number) {
  const { float, kind, home, phase, load, scale } = body;
  // Neighbours take nearly the same way, so they keep their distance without collisions.
  const start = 0.015 * home.x + 0.01 * home.z;
  const way = start + (DRIFT.pace / DRIFT.radius) * time;
  let x =
    home.x + DRIFT.radius * (Math.cos(way) - Math.cos(start)) + 0.1 * Math.sin(0.17 * time + phase);
  let z =
    home.z + DRIFT.radius * (Math.sin(way) - Math.sin(start)) + 0.1 * Math.cos(0.21 * time + phase);
  const yaw = body.yaw + 0.35 * Math.sin(0.13 * time + phase);
  float.update({ x, z }, yaw, dt);
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw);
  const slopeX = Math.tan(float.roll),
    slopeZ = -Math.tan(float.pitch);
  x += SWING * (slopeX * cos + slopeZ * sin);
  z += SWING * (slopeZ * cos - slopeX * sin);
  // A barrel rolls the way it moves sideways.
  body.spin -= (GRIP / (BARREL * scale)) * ((x - body.x) * cos - (z - body.z) * sin);
  body.x = x;
  body.z = z;
  const [empty, full] = kinds[kind].lift;
  dummy.position.set(x, float.y + scale * T.MathUtils.lerp(empty, full, load), z);
  dummy.rotation.set(float.pitch, yaw, kind === "barrel" ? body.spin : float.roll);
  dummy.scale.setScalar(scale);
  dummy.updateMatrix();
  cargo[kind].setMatrixAt(body.index, dummy.matrix);
}

const input = document.getElementById("count");
const cost = document.getElementById("cost");
if (!(input instanceof HTMLInputElement) || !cost) throw Error("Missing controls");
input.value = params.get("count") ?? "120";
let afloat: Floating[] = [];
let now = 0;
function setCount(count: number) {
  // Long enough for new pieces to lie on the water at once, also while the scene is paused.
  for (const body of bodies.slice(afloat.length, count)) place(body, now, 10);
  for (const mesh of Object.values(cargo)) mesh.instanceMatrix.needsUpdate = true;
  afloat = bodies.slice(0, count);
  for (const [kind, mesh] of Object.entries(cargo))
    mesh.count = afloat.filter((body) => body.kind === kind).length;
  const output = input?.nextElementSibling;
  if (output) output.textContent = String(count);
}
input.addEventListener("input", () => setCount(input.valueAsNumber));
setCount(input.valueAsNumber);

const { start, controls } = await host.connect(water);
controls.maxDistance = 45;
controls.addEventListener("change", () => sky.position.copy(camera.position));

/** A piece farther away than this (m) moves in one frame of three, which is too small to see. */
const FAR = 14;
let turn = 0;
let spent = 0,
  frames = 0;
start((time, dt) => {
  const began = performance.now();
  now = time;
  turn = (turn + 1) % 3;
  for (const [i, body] of afloat.entries()) {
    body.waited += dt;
    const { x, z } = camera.position;
    if (i % 3 !== turn && Math.hypot(body.x - x, body.z - z) > FAR) continue;
    place(body, time, body.waited);
    body.waited = 0;
  }
  for (const mesh of Object.values(cargo)) mesh.instanceMatrix.needsUpdate = true;
  spent += performance.now() - began;
  if (++frames < 60) return;
  cost.textContent = `${(spent / frames).toFixed(2)} ms`;
  spent = frames = 0;
});
