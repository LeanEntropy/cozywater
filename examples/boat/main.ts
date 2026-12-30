import { Floater, type FoamTrailOptions, Water } from "cozywater";
import * as T from "three";
import { addSky } from "../sky";
import { prepare } from "../stage";
import { Trim } from "../trim";
import { Pilot } from "./course";
import { boat, HULL } from "./model";

// A fast boat on open water with a foam trail. ?speed=1 to 10 sets its top speed in m/s,
// ?foam=0 turns the trail off.
const host = await prepare(
  "Fast boat",
  "White foam trails a fast boat and soon breaks up",
  [-12, 11, 22],
  [-4, 0, 8],
);
const { scene, camera, renderer, tier, sun, golden } = host;
const params = new URLSearchParams(location.search);
if (!golden) sun.position.set(-12, 16, 14);
const sky = addSky(scene, camera, sun, golden);
scene.fog = new T.FogExp2(golden ? "#ffbf88" : "#c2dfeb", 0.008);

const options = { scene, camera, bounds: { size: 128 }, preset: "lake" as const, quality: tier };
const water =
  renderer instanceof T.WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;
water.setPreset({
  calm: 0.8,
  calmRange: 0,
  swell: 0,
  windWaves: 0,
  wakeFoam: 0,
  deep: "#0a5670",
  shallow: "#2fa596",
  reflection: 0.35,
});

const hull = boat();
scene.add(hull);
const pilot = new Pilot();
const yaw = () => Math.atan2(Math.cos(pilot.heading), Math.sin(pilot.heading));

const input = (id: string) => {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLInputElement)) throw Error(`Missing ${id}`);
  return element;
};
const speed = input("speed"),
  foam = input("foam");
const trail = { strength: 1, startSpeed: 1.8, fullSpeed: 4.4, lifetime: 2.25 };
const units = {
  speed: " m/s",
  strength: "",
  startSpeed: " m/s",
  fullSpeed: " m/s",
  lifetime: " s",
};
speed.value = params.get("speed") ?? "5.8";
foam.checked = params.get("foam") !== "0";

const register = (foamTrail: boolean | FoamTrailOptions) =>
  water.addWakeSource({
    id: "boat",
    footprint: "box",
    radius: HULL.halfWidth,
    halfLength: HULL.halfLength,
    reserved: true,
    foamTrail,
    pose: () => ({
      x: pilot.x,
      z: pilot.z,
      yaw: yaw(),
      vx: Math.cos(pilot.heading) * pilot.speed,
      vz: Math.sin(pilot.heading) * pilot.speed,
    }),
  });
let wake = register(foam.checked && trail);
const keys = ["strength", "startSpeed", "fullSpeed", "lifetime"] as const;
for (const key of keys) input(key).value = String(trail[key]);
function show() {
  for (const [id, unit] of Object.entries(units)) {
    const output = input(id).nextElementSibling;
    if (output) output.textContent = input(id).value + unit;
  }
}
function apply() {
  for (const key of keys) trail[key] = input(key).valueAsNumber;
  // The trail needs a range of speeds to grow over.
  trail.fullSpeed = Math.max(trail.fullSpeed, trail.startSpeed + 0.1);
  input("fullSpeed").value = String(trail.fullSpeed);
  // A source keeps its settings, so replace it. With the same id its wake goes on.
  wake.remove();
  wake = register(foam.checked && trail);
  show();
}
for (const element of [foam, ...keys.map(input)]) element.addEventListener("input", apply);
speed.addEventListener("input", show);
show();

const float = new Floater(water, { points: "quad", radius: 0.8, tilt: 0.6, ease: 0.15 });
const trim = new Trim({ halfLength: HULL.halfLength });
const { start, controls } = await host.connect(water);
controls.maxDistance = 60;
const aim = new T.Vector3();
start((_, dt) => {
  pilot.move(speed.valueAsNumber, dt);
  float.update(pilot, yaw(), dt);
  hull.position.set(pilot.x, float.y, pilot.z);
  hull.rotation.set(float.pitch, yaw(), float.roll, "YXZ");
  trim.update(pilot.speed, dt, yaw());
  trim.apply(hull);
  // The view follows a little behind the boat, where the trail is.
  aim.set(pilot.x - 1.6 * Math.cos(pilot.heading), 0, pilot.z - 1.6 * Math.sin(pilot.heading));
  aim.sub(controls.target).multiplyScalar(1 - Math.exp(-dt / 0.55));
  controls.target.add(aim);
  camera.position.add(aim);
  controls.update();
  sky.position.copy(camera.position);
});
