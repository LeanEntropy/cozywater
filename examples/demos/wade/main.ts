import { Floater } from "cozywater";
import * as T from "three";
import { bank, floating } from "../../props";
import { stage } from "../../stage";
import { duckling, raft, reeds } from "./models";

function cove(x: number, z: number) {
  const d = 0.052 * x * x - z + 0.28 * Math.sin(x * 1.4) + 0.17 * Math.cos(x + z);
  return Math.min(1.6, d * (d > 0 ? 0.19 : 0.32));
}
const { params, scene, water, start, controls, camera, canvas, tier, onTier } = await stage(
  "lake",
  "Duckling Cove",
  "Steer the duckling with WASD or arrows · Click to splash · Drag to orbit",
  [0, 7.6, 12.3],
  [0, 0, 3.55],
  {
    source: { heightmap: cove },
    ramp: { sheet: "#bfe8c9", shallow: "#39a89c", deep: "#164977", shelf: 2.4 },
    foam: { waterline: 0.65, rings: 0.4, streaks: 0.5 },
  },
);
water.setPreset({ swell: 0.26, wakeFoam: 1.25 });
const { rock, stones } = await bank(scene, water, cove, 144, undefined, 0.5);
const post = { x: 1, z: 2.25, radius: 0.46, reflect: 0.5 };
const rocks = [
  [-5, 2, 1.13],
  [-4.15, 2.65, 0.48],
  [4.65, 1.7, 1.34],
  [3.5, 2.37, 0.64],
  [4.3, 3, 0.46],
  [-6, -1, 2],
  [6, -1, 1.8],
];
const solidRocks = !(params.has("probe") && params.has("openRock"));
for (const [x, z, r] of rocks) rock(x, z, r, undefined, solidRocks);
reeds(stones, cove);
stones.part(new T.CylinderGeometry(0.4, 0.52, 2.4, 14), 0x784832, post.x, 0, post.z);
stones.part(new T.CylinderGeometry(0.38, 0.38, 0.012, 14), 0xe8a867, post.x, 1.2, post.z);
for (let i = 0; i < 4; i++)
  stones.part(
    new T.TorusGeometry(0.41, 0.035, 7, 20).rotateX(Math.PI / 2),
    0xf5c984,
    post.x,
    1.07 - 0.065 * i,
    post.z,
  );
if (!(params.has("probe") && params.has("openPost"))) water.addObstacle(post);
const shore = stones.mesh();
shore.castShadow = true;
scene.add(shore);
const duck = duckling(),
  boat = raft();
scene.add(duck);
const shadow = new T.Mesh(
  new T.CircleGeometry(0.47, 24).rotateX(-Math.PI / 2),
  new T.MeshBasicMaterial({ color: 0x532810, transparent: true, opacity: 0.32, depthWrite: false }),
);
scene.add(shadow);
const sail = floating(scene, water, boat, 0.76, 1);
function moveRaft(time: number) {
  const a = time * 0.62 - 2.16;
  sail(
    3.35 * Math.sin(a),
    5.78 + 1.02 * Math.cos(a),
    Math.atan2(3.35 * Math.cos(a), -1.02 * Math.sin(a)),
  );
}
moveRaft(0);
duck.position.set(-2, 0.32, -0.24);
// Afloat, the duckling rides the same surface as the raft: four probes for heave, pitch and roll,
// and a wake from its motion through the water. Ashore it walks and leaves no wake.
const float = new Floater(water, { points: "quad", radius: 0.34, tilt: 1, ease: 0.22 });
const swim = { afloat: false, x: 0, z: 0, vx: 0, vz: 0 };
water.addWakeSource({
  pose: () =>
    swim.afloat
      ? { x: swim.x, z: swim.z, vx: swim.vx, vz: swim.vz, yaw: duck.rotation.y }
      : undefined,
  footprint: "box",
  radius: 0.3,
  halfLength: 0.42,
  reserved: true,
  // The shared vessel wiring's wake per metre of beam (tarn/vessel.ts).
  strength: 0.06,
});
const body = { position: () => duck.position, radius: 0.42, strength: 0.085 };
const button = document.createElement("button");
document.querySelector("aside")?.prepend(button);
let active = false;
function toggle(enabled: boolean, low: boolean) {
  if (!enabled) water.disableInteractive();
  active =
    enabled &&
    water.enableInteractive({ follow: body.position, resolution: low ? 128 : undefined });
  if (active) {
    water.addDisturber(body);
    for (const side of [-1, 1])
      water.addDisturber({
        position: () => boat.localToWorld(new T.Vector3(0.39 * side, 0, 0.95)),
        radius: 0.53,
        strength: 0.14,
      });
  }
  params.set("patch", active ? "on" : "off");
  button.textContent = active ? "Ripples on" : "Ripples off";
  button.setAttribute("aria-pressed", String(active));
}
let low = tier === "low";
toggle(params.has("patch") ? params.get("patch") === "on" : !low, low);
button.onclick = () => toggle(!active, low);
onTier.add((t) => {
  params.set("tier", t);
  low = t === "low";
  toggle(!low, low);
});
const keys = new Set<string>();
window.addEventListener("keydown", (e) => {
  if (!(e.target instanceof HTMLSelectElement)) keys.add(e.code);
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => keys.clear());
const ray = new T.Raycaster(),
  down = new T.Vector2();
canvas.addEventListener("pointerdown", (e) => down.set(e.clientX, e.clientY));
canvas.addEventListener("pointerup", (e) => {
  if (!active || down.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 5) return;
  ray.setFromCamera(
    new T.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2),
    camera,
  );
  const hit = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0)), new T.Vector3());
  if (hit && cove(hit.x, hit.z) < 0) water.splash(hit, 0.32, 0.53);
});
const blocks = [...rocks, [post.x, post.z, post.radius]];
const pressed = (key: string, arrow: string) => Number(keys.has(key) || keys.has(arrow));
let stride = 0;
start((time, dt) => {
  moveRaft(time);
  const dx = pressed("KeyD", "ArrowRight") - pressed("KeyA", "ArrowLeft");
  const dz = pressed("KeyS", "ArrowDown") - pressed("KeyW", "ArrowUp");
  const dir = new T.Vector3(dx, 0, dz)
    .normalize()
    .applyAxisAngle(new T.Vector3(0, 1, 0), controls.getAzimuthalAngle());
  const p = duck.position;
  const x = T.MathUtils.clamp(p.x + dir.x * dt * 2.2, -4.7, 4.7),
    z = T.MathUtils.clamp(p.z + dir.z * dt * 2.2, -1, 3.9);
  if (!blocks.some(([bx, bz, r]) => Math.hypot(x - bx, z - bz) < r + 0.39)) {
    const distance = Math.hypot(p.x - x, p.z - z);
    p.set(x, 0, z);
    stride += distance;
    if (distance > 0) duck.rotation.y = Math.atan2(dir.x, dir.z);
    if (stride > 0.54) {
      stride %= 0.54;
      if (cove(x, z) < 0) water.splash(p, 0.115, 0.39);
    }
  }
  const ground = cove(p.x, p.z) + 0.21;
  shadow.visible = ground > 0.09;
  shadow.position.set(p.x, ground - 0.18, p.z);
  shadow.rotation.x = 0.19;
  float.update(p, duck.rotation.y);
  const afloat = float.y > ground;
  if (dt > 0) {
    swim.vx = (p.x - swim.x) / dt;
    swim.vz = (p.z - swim.z) / dt;
  }
  Object.assign(swim, { afloat, x: p.x, z: p.z });
  p.y = afloat ? float.y : ground;
  duck.rotation.x = afloat ? float.pitch : 0;
  duck.rotation.z =
    !afloat && (dx || dz)
      ? 0.11 * Math.sin(stride * 11.64)
      : afloat
        ? float.roll
        : 0.035 * Math.sin(time * 3);
});
