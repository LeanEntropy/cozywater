import * as T from "three";
import { bank, crate, floating } from "../props";
import { stage } from "../stage";

/** Metres of level a second while the slider leads. */
const PACE = 0.15;

// A gentle beach (4.5 degrees) with a cove, a headland and a pool that a high tide reaches.
function ground(x: number, z: number) {
  const bend = 1.6 * Math.sin(0.32 * x + 0.6) + 0.5 * Math.sin(0.83 * x);
  const beach = 0.08 * (-z - 1 + bend);
  const pool = 0.42 * Math.exp(-((x - 5) ** 2 / 9 + (z + 9) ** 2 / 5));
  return Math.max(-3, beach - pool);
}
const { scene, water, start, params } = await stage(
  "lake",
  "Tide",
  "Move the slider · The water rises and falls over the beach",
  [-6.5, 5.6, 14],
  [0, 0, 0],
  {
    source: { heightmap: ground, resolution: 0.5 },
    swash: { height: 1, lace: true },
    ramp: { sheet: "#b9eadb", shallow: "#2fb0a8", deep: "#11446b", shelf: 2.3 },
  },
);
water.setPreset({
  wind: 0.6,
  calmRange: 0,
  shore: { fetch: 0.8, distantSwell: 0.12 },
  swell: 0.4,
  swellDepth: 2,
});
const { rock, stones } = await bank(scene, water, ground);
for (const [x, z, radius] of [
  [-6.5, 1.5, 0.9],
  [-5.4, 2.2, 0.45],
  [6.8, 0.6, 0.7],
])
  rock(x, z, radius, ground(x, z));
const pebbles = stones.mesh();
pebbles.castShadow = true;
scene.add(pebbles);

const post = new T.Mesh(
  new T.CylinderGeometry(0.16, 0.18, 2.6, 16),
  new T.MeshStandardMaterial({ color: "#8a5a3a", roughness: 0.9 }),
);
post.position.set(2.6, 0.45, 2.6);
post.castShadow = true;
scene.add(post);
water.addObstacle({ x: post.position.x, z: post.position.z, radius: 0.18 });

const box = crate();
box.castShadow = true;
box.scale.setScalar(0.8);
const place = floating(scene, water, box, 0.48);

const slider = document.querySelector("input"),
  readout = document.querySelector("output");
if (!slider || !readout) throw Error("Missing level control");
await Promise.all([
  // Bakes what a moving level needs, so the first move starts at once.
  water.setLevel(water.level),
  Promise.resolve().then(() => {
    slider.oninput = () => {
      const level = slider.valueAsNumber;
      water.setLevel(level, { over: Math.abs(level - water.level) / PACE });
    };
    start((time) => {
      // ?tide lets the water rise and fall on its own. High tide, like the end of the slider, leaves the
      // top of the big rock dry.
      if (params.has("tide")) {
        const level = -0.2 - 0.25 * Math.cos((time * Math.PI) / 3.9);
        water.setLevel(level);
        slider.valueAsNumber = level;
      }
      place(-0.6, 5.4, 0.5 + 0.1 * Math.sin(0.4 * time));
      readout.value = `${water.level.toFixed(2)} m`;
    });
  }),
]);
