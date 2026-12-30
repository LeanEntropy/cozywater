import { Floater, Water } from "cozywater";
import * as T from "three";
import { boat, HULL } from "../boat/model";
import { addSky } from "../sky";
import { prepare } from "../stage";
import { Trim } from "../trim";
import { boats, buoys, pilot } from "./course";

// Up to four fast boats cut across each other's foam. ?boats=1 to 4 sets how many there are and
// ?foam=0 to 4 how many of them have a foam trail. ?wash=0.8 adds the older, soft wake foam.
const params = new URLSearchParams(location.search);
const host = await prepare(
  "Powerboat race",
  "Up to four boats cross each other's foam",
  [-12.5, 24.5, 33.5],
  [-2.5, 0, 0],
);
const { scene, camera, renderer, tier, sun, golden } = host;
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
  wakeFoam: Number(params.get("wash") ?? 0),
  deep: "#0a5670",
  shallow: "#2fa596",
  reflection: 0.35,
});

const colors = [
  ["#27406b", "#c8412f"],
  ["#b23a2c", "#f3ead6"],
  ["#d79a2b", "#27406b"],
  ["#2c7a62", "#d79a2b"],
] as const;
let time = 0;
const team = boats.map((plan, i) => {
  const hull = boat(...(colors[i] ?? colors[0]));
  const float = new Floater(water, { points: "quad", radius: 0.8, tilt: 0.6, ease: 0.15 });
  const trim = new Trim({ halfLength: HULL.halfLength });
  let wake: ReturnType<typeof water.addWakeSource> | undefined;
  scene.add(hull);
  return {
    race(on: boolean, foamTrail: boolean) {
      hull.visible = on;
      if (on && !wake)
        wake = water.addWakeSource({
          id: `boat-${i + 1}`,
          footprint: "box",
          radius: HULL.halfWidth,
          halfLength: HULL.halfLength,
          foamTrail,
          pose: () => pilot(plan, time),
        });
      if (on) return;
      wake?.remove();
      wake = undefined;
    },
    move(dt: number) {
      const at = pilot(plan, time);
      float.update(at, at.yaw, dt);
      hull.position.set(at.x, float.y, at.z);
      // The boat leans into its turns.
      const lean = Math.atan((0.22 * at.speed ** 2 * at.bend) / 9.8);
      hull.rotation.set(float.pitch, at.yaw, float.roll + lean, "YXZ");
      trim.update(at.speed, dt);
      trim.apply(hull);
    },
  };
});

// Buoys only float. They make no ripples of their own.
const marks = buoys.map((at) => {
  const group = new T.Group();
  const part = (geometry: T.BufferGeometry, color: string, y: number) => {
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color, roughness: 0.55 }));
    mesh.position.y = y;
    group.add(mesh);
  };
  part(new T.CylinderGeometry(0.5, 0.42, 0.5, 24), "#e8622a", 0.05);
  part(new T.CylinderGeometry(0.2, 0.44, 0.7, 24), "#e8622a", 0.65);
  part(new T.CylinderGeometry(0.29, 0.36, 0.22, 24), "#f6efe0", 0.68);
  part(new T.SphereGeometry(0.17, 16, 12), "#f6efe0", 1.08);
  scene.add(group);
  return { at, group, float: new Floater(water, { radius: 0.4, tilt: 0.9, ease: 0.08 }) };
});

const input = document.getElementById("boats");
if (!(input instanceof HTMLInputElement)) throw Error("Missing boats");
input.value = params.get("boats") ?? "4";
const foam = Number(params.get("foam") ?? 4);
function apply(count: HTMLInputElement) {
  if (count.nextElementSibling) count.nextElementSibling.textContent = count.value;
  for (const [i, one] of team.entries()) one.race(i < count.valueAsNumber, i < foam);
}
input.addEventListener("input", () => apply(input));
apply(input);

const { start, controls } = await host.connect(water);
controls.maxDistance = 60;
start((_, dt) => {
  time += dt;
  for (const one of team) one.move(dt);
  for (const { at, group, float } of marks) {
    float.update(at, 0, dt);
    group.position.set(at.x, float.y, at.z);
    group.rotation.set(float.pitch, 0, float.roll, "YXZ");
  }
  controls.update();
  sky.position.copy(camera.position);
});
