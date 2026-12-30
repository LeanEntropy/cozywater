import { Floater, Water } from "cozywater";
import * as T from "three";
import { boat, HULL } from "../boat/model";
import { prepare } from "../stage";
import { lantern, nightSky, shoreline } from "./shore";

// A slow boat on calm dark water. The water it stirs glows, and lanterns glint on the surface.
// ?glow=0 to 4 sets how bright the wake is, ?speed=0.4 to 2.5 the boat's speed in m/s.
const host = await prepare(
  "Night wake",
  "Stirred water glows behind a slow boat · Drag to orbit",
  [-6.5, 2.9, 15],
  [-4.2, 1.2, 6.1],
);
const { scene, camera, renderer, tier, sun } = host;
const params = new URLSearchParams(location.search);
// It is always night here.
for (const button of document.querySelectorAll("button"))
  if (["Golden hour", "11:00"].includes(button.textContent)) button.remove();

const horizon = new T.Color("#1c2c47");
scene.background = horizon;
scene.fog = new T.FogExp2(horizon, 0.009);
sun.color.set("#a9c2f0");
sun.intensity = 0.75;
sun.position.set(15, 2.7, -20);
scene.traverse((light) => {
  if (!(light instanceof T.HemisphereLight)) return;
  light.color.set("#6f8fc4");
  light.groundColor.set("#26334a");
  light.intensity = 0.75;
});
const sky = nightSky(scene, sun, horizon);

const hull = boat();
const own = lantern(1.6, 5, 5);
own.model.position.set(0, 1.02, 1.3);
const pole = new T.Mesh(
  new T.CylinderGeometry(0.03, 0.035, 0.46, 8),
  new T.MeshStandardMaterial({ color: "#51331a" }),
);
pole.position.set(0, 0.8, 1.3);
hull.add(pole, own.model);
scene.add(hull);
const lanterns = [own, ...shoreline(scene)];

const options = {
  scene,
  camera,
  bounds: { size: 128 },
  preset: "lake" as const,
  quality: tier,
  // No white foam round the hull.
  shore: { foam: false as const },
  optics: { lamps: lanterns.map(({ light }) => light) },
};
const water =
  renderer instanceof T.WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;

const input = (id: string) => {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLInputElement)) throw Error(`Missing ${id}`);
  return element;
};
const speed = input("speed"),
  glow = input("glow"),
  color = input("color"),
  lit = input("lit");
speed.value = params.get("speed") ?? "1.5";
glow.value = params.get("glow") ?? "2.2";
function apply() {
  water.setPreset({
    calm: 0.84,
    calmRange: 0,
    swell: 0,
    windWaves: 0.5,
    wakeFoam: 0,
    deep: "#0a1f33",
    shallow: "#1d4a58",
    wakeGlow: glow.valueAsNumber,
    glowColor: color.value,
  });
  for (const { model } of lanterns) model.visible = lit.checked;
  for (const [element, unit] of [
    [speed, " m/s"],
    [glow, ""],
  ] as const) {
    const output = element.nextElementSibling;
    if (output) output.textContent = element.value + unit;
  }
}
for (const element of [speed, glow, color, lit]) element.addEventListener("input", apply);
apply();

// A wide oval in front of the land.
const course = { x: 13, z: 6.5 };
let turn = 1.9;
/** The turn after going on by some metres, or back. */
const further = (from: number, metres: number) =>
  from + metres / Math.hypot(course.x * Math.sin(from), course.z * Math.cos(from));
const onCourse = (turn: number) => ({
  x: course.x * Math.cos(turn),
  z: course.z * Math.sin(turn),
  yaw: Math.atan2(-course.x * Math.sin(turn), course.z * Math.cos(turn)),
});
let at = onCourse(turn);
water.addWakeSource({
  id: "boat",
  footprint: "box",
  radius: HULL.halfWidth,
  halfLength: HULL.halfLength,
  reserved: true,
  pose: () => ({
    ...at,
    vx: speed.valueAsNumber * Math.sin(at.yaw),
    vz: speed.valueAsNumber * Math.cos(at.yaw),
  }),
});
// The wake of a slow boat is short. Seven still sources along the path behind it keep the
// water glowing for about seven seconds. They make no ripples of their own.
const GLOW = { sources: 7, length: 1.5 };
for (let i = 0; i < GLOW.sources; i++)
  water.addWakeSource({
    footprint: "box",
    radius: 0.1 + 0.02 * i,
    halfLength: GLOW.length / 2,
    pose: () => {
      const spacing = Math.min(GLOW.length, speed.valueAsNumber);
      let back = further(turn, -HULL.halfLength);
      for (let j = 0; j < i + 0.5; j++) back = further(back, j ? -spacing : -0.4);
      return { ...onCourse(back), vx: 0, vz: 0, strength: 0.85 * (1 - i / GLOW.sources) };
    },
  });

const float = new Floater(water, { points: "quad", radius: 0.8, tilt: 0.7, ease: 0.08 });
const { start, controls } = await host.connect(water);
controls.maxDistance = 40;
const step = new T.Vector3();
start((_, dt) => {
  turn = further(turn, speed.valueAsNumber * dt);
  at = onCourse(turn);
  float.update(at, at.yaw, dt);
  hull.position.set(at.x, float.y, at.z);
  hull.rotation.set(float.pitch, at.yaw, float.roll, "YXZ");
  step.set(at.x, 1.2, at.z).sub(controls.target);
  step.multiplyScalar(1 - Math.exp(-dt / 0.9));
  controls.target.add(step);
  camera.position.add(step);
  controls.update();
  sky.position.copy(camera.position);
});
