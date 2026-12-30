import { Floater, Water } from "cozywater";
import * as T from "three";
import { addSky } from "../sky";
import { prepare } from "../stage";
import { HULL, lid, rowingBoat } from "./model";

// An open boat whose floor lies below the waterline. An invisible lid keeps the water out.
// ?lid=0 leaves it out, ?lean=20 leans the boat over (degrees).
const host = await prepare(
  "Dry boat",
  "An invisible lid keeps the water out of an open boat",
  [2.6, 2.5, 3.6],
  [0, 0.1, 0],
);
const { scene, camera, renderer, tier, sun, golden } = host;
const params = new URLSearchParams(location.search);
if (!golden) sun.position.set(-12, 16, 14);
const sky = addSky(scene, camera, sun, golden);

const input = (id: string) => {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLInputElement)) throw Error(`Missing ${id}`);
  return element;
};
const dry = input("lid"),
  lean = input("lean");
dry.checked = params.get("lid") !== "0";
lean.value = params.get("lean") ?? "0";

const boat = rowingBoat();
const cover = lid();
boat.add(cover);
scene.add(boat);

const options = {
  scene,
  camera,
  bounds: { size: 128 },
  preset: "lake" as const,
  quality: tier,
  // The mirror image is drawn without the lid.
  reflection: {
    onBegin: () => {
      cover.visible = false;
    },
    onEnd: () => {
      cover.visible = dry.checked;
    },
  },
};
const water =
  renderer instanceof T.WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;
water.setPreset({ calm: 0.6, swell: 0.5, wakeFoam: 0.3 });
water.addWakeSource({
  object: boat,
  footprint: "box",
  radius: HULL.halfWidth,
  halfLength: HULL.halfLength,
  reserved: true,
});

const float = new Floater(water, { points: "quad", radius: 0.7, tilt: 0.8, ease: 0.15 });
const { start } = await host.connect(water);
start((_, dt) => {
  float.update({ x: 0, z: 0 }, 0, dt);
  boat.position.y = float.y;
  boat.rotation.set(float.pitch, 0, float.roll + T.MathUtils.degToRad(lean.valueAsNumber), "YXZ");
  const output = lean.nextElementSibling;
  if (output) output.textContent = `${lean.value}°`;
  sky.position.copy(camera.position);
});
