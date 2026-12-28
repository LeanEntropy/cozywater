import * as T from "three";
import { bank, crate, floating } from "../props";
import { stage } from "../stage";

// One height function drives both the island mesh and the worker's wet mask.
function island(x: number, z: number) {
  const d =
    8.2 - Math.hypot(x + 4, z + 8) + 0.48 * Math.sin(x * 0.91 + z * 0.4) + 0.32 * Math.sin(z * 1.3);
  return d < 0 ? d * (0.18 + Math.min(0.38, -d * 0.052)) : d * 0.155;
}
const { scene, water, start, onTier } = await stage(
  "lake",
  "Island shallows",
  "Watch the foam retreat and the wet sand dry. Drag to orbit.",
  [4, 7, 10.5],
  [0.2, 0, 1.6],
  {
    source: { heightmap: island },
    ramp: { sheet: "#96dacf", shallow: "#39aaad", deep: "#144d73", shelf: 2.5 },
    foam: { waterline: 1, rings: 0.62, streaks: 1 },
  },
);
const { rock, stones } = await bank(scene, water, island, undefined, undefined, 0.5);
rock(-5, 1.7, 0.85);
rock(-4.2, 2.52, 0.38);
rock(-2.9, 1.15, 0.26);
rock(4.35, -3.4, 1.02);
rock(3.92, -2.4, 0.44);
rock(-6, -2, 1.7);
rock(-4.9, -1.8, 1.1);
for (let i = 0; i < 3; i++) {
  const x = -1.15 + i * 1.52,
    z = 0.64 + i * 0.32;
  const top = 1.3 - i * 0.19;
  stones.part(new T.CylinderGeometry(0.16, 0.21, top + 1, 12), 0x75452c, x, (top - 1) / 2, z);
  stones.part(new T.CylinderGeometry(0.143, 0.143, 0.014, 12), 0xd79757, x, top, z);
  for (let j = 0; j < 3; j++) {
    stones.part(
      new T.TorusGeometry(0.17, 0.026, 6, 16).rotateX(Math.PI / 2),
      0xe8bb74,
      x,
      top - 0.14 - j * 0.048,
      z,
    );
  }
  water.addObstacle({ x, z, radius: 0.19, reflect: 0.5 });
}
const shoreProps = stones.mesh();
shoreProps.castShadow = true;
scene.add(shoreProps);
water.setPreset({ wakeFoam: 1.35, swell: 0.55, swellDepth: 2 });
const box = crate();
box.scale.setScalar(0.76);
// Only a touch of foam at its waterline.
const place = floating(scene, water, box, 0.5, 0.5, false, 0.09);
// Bow ripples as the Tarn raft makes them (demos/tarn/vessel.ts), at the size of the crate: two
// discs at the leading corners pulse with the distance travelled.
// Ripples run at about 40 cells a second, so this small fine patch makes them slower than the
// crate. They sweep back from its corners and stay close, as they do on the faster raft.
const SPEED = 0.95; // m/s
let travel = 0;
function ripples() {
  const patch = { size: 8, resolution: 400, follow: () => box.position };
  if (!water.enableInteractive(patch)) return;
  for (const side of [-1, 1])
    water.addDisturber({
      position: () => {
        const angle = box.rotation.y + (side * Math.PI) / 4;
        return {
          x: box.position.x + 0.5 * Math.sin(angle),
          z: box.position.z + 0.5 * Math.cos(angle),
        };
      },
      radius: 0.17,
      get strength() {
        const phase = 5.7 * travel + 1.3 * side + Math.sin(3.5 * travel + side);
        return 0.011 + 0.034 * Math.max(0, Math.sin(phase));
      },
    });
}
ripples();
onTier.add(ripples);
let a = 0;
start((_, dt) => {
  // An oval with rounded ends, at a steady speed.
  const dx = 2.9 * Math.cos(a) + 0.45 * Math.cos(3 * a);
  const dz = -1.35 * Math.sin(a);
  a += (SPEED * dt) / Math.hypot(dx, dz);
  travel += SPEED * dt;
  place(
    0.7 + 2.9 * Math.sin(a) + 0.15 * Math.sin(3 * a),
    3.95 + 1.35 * Math.cos(a),
    Math.atan2(dx, dz),
  );
});
