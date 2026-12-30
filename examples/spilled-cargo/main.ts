import { Floater, Water } from "cozywater";
import * as T from "three";
import { addSky } from "../sky";
import { prepare } from "../stage";
import { kinds, meshes, spill } from "./cargo";
import { type Body, Rings } from "./rings";

// Many crates, barrels and planks on gentle waves. Each has its own Floater, but only the
// nearest ones make rings. ?count=10 to 300 sets how many there are.
const MOST = 300;
const host = await prepare(
  "Spilled cargo",
  "Every piece rides the same waves the water draws · Drag to orbit",
  [3, 3.4, 11],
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
  wakeFoam: 0,
  deep: "#0c6480",
  shallow: "#38b3a4",
  reflection: 0.4,
});

const items = spill(MOST);
const cargo = meshes(items);
scene.add(...Object.values(cargo));
const bodies = items.map((item) => {
  const { probe, ease } = kinds[item.kind];
  return {
    ...item,
    x: item.home.x,
    y: 0,
    waited: 0,
    z: item.home.z,
    float: new Floater(water, { points: "quad", radius: probe, tilt: 0.9, ease }),
  };
});
type Floating = (typeof bodies)[number];

/** The water carries neighbours the same way, so they keep their distance without collisions. */
function drift(body: Floating, time: number) {
  const { x, z } = body.home;
  body.x = x + 0.9 * Math.sin(0.11 * time + 0.05 * x + 0.03 * z);
  body.z = z + 0.7 * Math.sin(0.09 * time + 0.04 * z - 0.03 * x + 1);
}

const dummy = new T.Object3D();
dummy.rotation.order = "YXZ";
function place(body: Floating, time: number, dt?: number) {
  drift(body, time);
  const { float, kind, phase } = body;
  const yaw = body.yaw + 0.35 * Math.sin(0.13 * time + phase);
  float.update(body, yaw, dt);
  body.y = float.y;
  dummy.position.set(body.x, float.y + kinds[kind].lift * body.scale, body.z);
  dummy.rotation.set(float.pitch, yaw, float.roll);
  dummy.scale.setScalar(body.scale);
  dummy.updateMatrix();
  cargo[kind].setMatrixAt(body.index, dummy.matrix);
}

for (const body of bodies) place(body, 0);

const input = document.getElementById("count");
const cost = document.getElementById("cost");
if (!(input instanceof HTMLInputElement) || !cost) throw Error("Missing controls");
input.value = params.get("count") ?? "120";
let afloat: Floating[] = [];
let ringing: Body[] = [];
function setCount(count: number) {
  afloat = bodies.slice(0, count);
  ringing = afloat.filter(({ kind }) => kinds[kind].rings);
  for (const [kind, mesh] of Object.entries(cargo))
    mesh.count = afloat.filter((body) => body.kind === kind).length;
  const output = input?.nextElementSibling;
  if (output) output.textContent = String(count);
}
input.addEventListener("input", () => setCount(input.valueAsNumber));
setCount(input.valueAsNumber);

const rings = new Rings(water, { radius: 0.42, strength: 4 });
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
  turn = (turn + 1) % 3;
  for (const [i, body] of afloat.entries()) {
    body.waited += dt;
    const { x, z } = camera.position;
    if (i % 3 !== turn && Math.hypot(body.x - x, body.z - z) > FAR) continue;
    place(body, time, body.waited);
    body.waited = 0;
  }
  for (const mesh of Object.values(cargo)) mesh.instanceMatrix.needsUpdate = true;
  // Rings go to the pieces between the camera and the point it looks at.
  const { target } = controls;
  rings.update(
    ringing,
    0.65 * target.x + 0.35 * camera.position.x,
    0.65 * target.z + 0.35 * camera.position.z,
    dt,
  );
  spent += performance.now() - began;
  if (++frames < 60) return;
  cost.textContent = `${(spent / frames).toFixed(2)} ms`;
  spent = frames = 0;
});
