import * as T from "three";
import { bank, floating, Model } from "../props";
import { stage } from "../stage";

// A uniform cubic spline with control points spaced eight metres downstream.
const knots = [-2, 4, 1, -3, 0, 2, -1, 1];
function center(z: number) {
  const k = z / 8 + 3;
  const i = Math.floor(k);
  const point = (j: number) => knots[T.MathUtils.euclideanModulo(i + j, knots.length)];
  const a = point(0),
    b = point(1),
    m = (b - point(-1)) * 0.5,
    n = (point(2) - a) * 0.5,
    t = k - i;
  return a + t * (m + t * (3 * (b - a) - 2 * m - n + t * (2 * (a - b) + m + n)));
}
function flow(x: number, z: number): [number, number] {
  const dx = (center(z + 0.1) - center(z - 0.1)) * 5;
  const speed = T.MathUtils.lerp(1.5, 0.6, T.MathUtils.smoothstep(Math.abs(x - center(z)), 0, 5));
  // Bed friction slows the margins, leaving fast riffles on submerged shoals.
  const depth = Math.max(0, -valley(x, z));
  const dz = (speed * T.MathUtils.smoothstep(depth, 0, 0.95)) / Math.hypot(dx, 1);
  return [dx * dz, dz];
}
function valley(x: number, z: number) {
  const d = Math.abs(x - center(z)) - 5 + 0.35 * Math.sin(1.45 * z);
  return d * (d < 0 ? 0.56 : 0.24);
}
const { scene, water, start } = await stage(
  "river",
  "Following the current",
  "Drag to orbit · Follow the log around the bend",
  [3, 7, 10],
  [-1.7, 0, 0],
  { source: { heightmap: valley }, flow },
);
const { rock, stones } = await bank(scene, water, valley);
for (const [offset, z, r] of [
  [2.9, -4, 0.88],
  [3.5, -3, 0.43],
  [-2.8, 0.5, 0.82],
  [-3.65, 1.15, 0.44],
  [2.7, 4, 0.54],
  [-3, -9, 1.25],
]) {
  const x = center(z) + offset;
  rock(x, z, r);
  // A fixed source in flowing water sheds a wake opposite its relative velocity.
  water.addWakeSource({ pose: () => ({ x, z, vx: 0, vz: 0 }), radius: r });
}
const shoreProps = stones.mesh();
shoreProps.castShadow = true;
scene.add(shoreProps);
const log = new Model();
log.part(new T.CylinderGeometry(0.27, 0.33, 2.6, 12).rotateX(Math.PI / 2), 0x803e24, 0, 0, 0);
for (const side of [-1, 1])
  for (let i = 0; i < 4; i++) {
    log.part(
      new T.CylinderGeometry(0.24 - i * 0.06, 0.24 - i * 0.06, 0.012, 12).rotateX(Math.PI / 2),
      i % 2 ? 0xba6936 : 0xf8b76a,
      0,
      0,
      side * (1.3 + i * 0.009),
    );
  }
log.part(new T.CylinderGeometry(0.09, 0.15, 0.5, 8).rotateZ(-0.55), 0x844126, 0.16, 0.29, -0.48);
const place = floating(scene, water, log.mesh(), 0.31, 1.3, true);
water.setPreset({ swell: 0.35, swellDepth: 2 });
let z = -5,
  x = center(z);
start((_, dt) => {
  const { flowX, flowZ } = water.sample(x, z);
  x += flowX * dt;
  z += flowZ * dt;
  if (z > 22) {
    z = -17;
    x = center(z);
  }
  place(x, z, Math.atan2(flowX, flowZ));
});
