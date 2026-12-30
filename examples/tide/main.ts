import { Floater } from "cozywater";
import * as T from "three";
import { bank } from "../props";
import { addSky } from "../sky";
import { stage } from "../stage";
import { ground, meadow, planting } from "./cove";
import { dinghy, HULL } from "./dinghy";
import { buoy, post, QUAY, quay } from "./harbour";
import { Moored, Rope } from "./moored";

// The tide of a small harbour. ?level=-0.6 to 0.05 holds the water there.
/** Lowest and highest tide (m) and the time of a whole tide. High tide, like the end of the slider,
 * leaves the top of the big rock dry. */
const TIDE = { low: -0.45, high: 0.05, seconds: 7.8 };
/** Most metres of level a second. */
const PACE = 0.21;

const { scene, water, start, params, camera, sun, golden, renderer } = await stage(
  "lake",
  "Tide",
  "The boat rests on the sand until the tide lifts it",
  [-5.7, 4.2, 14.4],
  [0.6, 0.1, -0.6],
  {
    source: { heightmap: ground, resolution: 0.5 },
    swash: { height: 1, lace: true },
    ramp: { sheet: "#b9eadb", shallow: "#2fb0a8", deep: "#11446b", shelf: 2.3 },
  },
);
if (!golden) sun.position.set(-13, 15, 9);
const sky = addSky(scene, camera, sun, golden);
scene.fog = new T.FogExp2(golden ? "#ffbf88" : "#c2dfeb", 0.013);
water.setPreset({
  wind: 0.5,
  calmRange: 0,
  shore: { fetch: 0.8, distantSwell: 0.12 },
  swell: 0.25,
  swellDepth: 2,
});

const stony = (x: number, z: number) =>
  Math.abs(x - QUAY.x) > 2.6 && ground(x, z) < 0.8 && Math.sin(x * 12.9 + z * 7.3) > -0.2;
const { rock, stones, terrain } = await bank(scene, water, ground, 300, stony);
meadow(terrain);
for (const [x, z, radius] of [
  [-6.5, 1.5, 0.9],
  [-5.4, 2.2, 0.45],
  [-7.9, 0.4, 0.6],
  [9.6, 1.4, 0.7],
  [10.6, 0.4, 0.45],
])
  rock(x, z, radius, ground(x, z));
planting(stones);
for (const [x, z, staff] of [
  [3.4, 6.2, true],
  [-1.4, 5.6, false],
] as const) {
  post(stones, x, z, ground(x, z) - 0.4, staff ? 1 : 0.75, staff);
  water.addObstacle({ x, z, radius: 0.13 });
}
for (const solid of [stones.mesh(), quay().mesh()]) {
  solid.castShadow = solid.receiveShadow = true;
  scene.add(solid);
}
const { x: quayX, z: quayZ, halfWidth, halfLength } = QUAY;
water.addObstacle({ x: quayX, z: quayZ, halfWidth, halfLength, reflect: 0.2 });

const hull = dinghy(),
  float = buoy();
hull.name = "dinghy";
hull.castShadow = hull.receiveShadow = float.castShadow = true;
const rope = new Rope(3.1);
scene.add(hull, float, rope.mesh);
const ride = new Floater(water, { radius: 0.3, tilt: 0.8, ease: 0.12 });
const bow = new T.Vector3(),
  bollard = new T.Vector3(quayX - halfWidth + 0.35, QUAY.top + 0.2, 4.6);

const [slider, auto] = document.querySelectorAll("input"),
  readout = document.querySelector("output");
if (!slider || !auto || !readout) throw Error("Missing level control");
const middle = (TIDE.low + TIDE.high) / 2,
  swing = (TIDE.high - TIDE.low) / 2;
/** Angle of the tide, 0 at low water. */
let phase = 0,
  level = TIDE.low;
auto.checked = !params.has("level");
if (!auto.checked) level = T.MathUtils.clamp(Number(params.get("level")), -0.6, TIDE.high);
slider.valueAsNumber = level;
slider.oninput = () => {
  auto.checked = false;
};
auto.onchange = () => {
  phase = Math.acos(T.MathUtils.clamp((middle - level) / swing, -1, 1));
};
// The water reaches a new level during updates, so let it get there before the first picture.
let there = false;
water.setLevel(level).then(() => {
  there = true;
});
while (!there) {
  water.update(0);
  await new Promise(requestAnimationFrame);
}

const boat = new Moored(water, ground, 0.8, 5, 2);
let shadowAt = Number.NaN;
start((_, dt) => {
  if (auto.checked) {
    phase += (dt * 2 * Math.PI) / TIDE.seconds;
    slider.valueAsNumber = middle - swing * Math.cos(phase);
  }
  const goal = auto.checked ? middle - swing * Math.cos(phase) : slider.valueAsNumber;
  level += T.MathUtils.clamp(goal - level, -PACE * dt, PACE * dt);
  water.setLevel(level);
  readout.value = `${water.level.toFixed(2)} m`;

  boat.update(dt);
  boat.place(hull);
  ride.update({ x: -3.3, z: 7.9 }, 0, dt);
  float.position.set(-3.3, ride.y, 7.9);
  float.rotation.set(ride.pitch, 0, ride.roll);
  hull.updateMatrixWorld();
  rope.update(bollard, hull.localToWorld(bow.set(0, 0.46, HULL.halfLength - 0.08)));
  // On WebGL2 the stage draws the shadows only once. Draw them again as the boat moves.
  if (renderer instanceof T.WebGLRenderer && !(Math.abs(boat.y - shadowAt) < 0.001)) {
    shadowAt = boat.y;
    renderer.shadowMap.needsUpdate = true;
  }
  sky.position.copy(camera.position);
});
