import { Water } from "cozywater";
import * as T from "three";
import { addSky } from "../sky";
import { prepare } from "../stage";

// One plain hexagonal block in open water: part of it under the surface, part of it above.
// ?waves=0 to 1 sets the size of the waves, 0 for still water. ?wall=0 does not register the block
// with the water. ?ringLife=1 gives the long-lived rings of 0.4.1.
const RADIUS = 3;
const TOP = 1.1;
const BOTTOM = -4;

const host = await prepare(
  "Hexa Block",
  "Waves lap at the block and ripples leave it",
  [6, 6.5, -10.5],
  [0, 0, -1],
);
const { scene, camera, renderer, tier, sun, golden } = host;
const params = new URLSearchParams(location.search);
sun.position.set(-16, 9, -4);
const sky = addSky(scene, camera, sun, golden);
scene.fog = new T.FogExp2("#c2dfeb", 0.008);

const options = { scene, camera, bounds: { size: 128 }, preset: "lake" as const, quality: tier };
const water =
  renderer instanceof T.WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;
const waves = T.MathUtils.clamp(Number(params.get("waves") ?? 0.6), 0, 1);
water.setPreset({
  wind: waves,
  calmRange: 0,
  swell: 0,
  deep: "#0f7a68",
  shallow: "#4fc9a8",
});

const outline = Array.from({ length: 6 }, (_, i): [number, number] => {
  const angle = (i * Math.PI) / 3;
  return [RADIUS * Math.cos(angle), RADIUS * Math.sin(angle)];
});
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const settings = { ringLife: 0.35, reflect: 0.5 };
let wall: { remove(): void } | undefined;
function apply() {
  for (const key of ["ringLife", "reflect"] as const) {
    settings[key] = input(key).valueAsNumber;
    const output = input(key).nextElementSibling;
    if (output) output.textContent = input(key).value;
  }
  // An obstacle keeps its settings, so replace it.
  wall?.remove();
  if (params.get("wall") !== "0") wall = water.addObstacle({ outline, ...settings });
}
for (const key of ["ringLife", "reflect"] as const) {
  input(key).value = params.get(key) ?? String(settings[key]);
  input(key).addEventListener("input", apply);
}
apply();

const shape = new T.Shape(outline.map(([x, z]) => new T.Vector2(x, -z)));
const geometry = new T.ExtrudeGeometry(shape, { depth: TOP - BOTTOM, bevelEnabled: false });
geometry.rotateX(-Math.PI / 2).translate(0, BOTTOM, 0);
scene.add(new T.Mesh(geometry, new T.MeshStandardMaterial({ color: "#d8c39c", roughness: 0.95 })));

const { start, controls } = await host.connect(water);
controls.maxDistance = 60;
controls.addEventListener("change", () => sky.position.copy(camera.position));
start();
