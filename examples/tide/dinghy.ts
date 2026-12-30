import * as T from "three";
import { Model } from "../props";

/** Half the length, depth of the keel under the waterline and height of the floor over it (m).
 * The floor lies above the waves, as the water does not know that a hull is hollow. */
export const HULL = { halfLength: 1.55, draft: 0.14, floor: 0.13 };

/** Half cross-section at t from -1 (stern) to 1 (bow), from the keel round to the floor. */
function section(t: number): [number, number][] {
  const taper = 1 - Math.max(0, (t - 0.05) / 0.95) ** 2.3;
  const w = Math.max(0.02, (t < 0 ? 0.62 - 0.1 * t * t : 0.62) * taper);
  const bottom = -HULL.draft + 0.2 * Math.max(0, t) ** 5;
  const rim = 0.36 + 0.13 * t * t;
  const inner = Math.max(0.01, w - 0.05);
  const at = (y: number) => w * (0.7 + (0.3 * (y - bottom)) / (rim - bottom));
  return [
    [0, bottom],
    [at(bottom), bottom + 0.03],
    [at(0.1), 0.1],
    [w, rim - 0.08],
    [w + 0.02, rim],
    [inner, rim],
    [Math.max(0.01, inner * 0.82), HULL.floor],
    [0, HULL.floor],
  ];
}
const PAINT = [0x7c2f26, 0x7c2f26, 0xf5eedd, 0x2f6f86, 0xb57a45, 0xd9b98a, 0xc7965c];

/** A rowing boat with its bow along +Z and its origin at the waterline. */
export function dinghy() {
  const m = new Model();
  const steps = 22;
  const rings = Array.from({ length: steps + 1 }, (_, i) => {
    const t = -1 + (2 * i) / steps;
    return { z: t * HULL.halfLength, points: section(t) };
  });
  const surface = (corners: number[], color: number) => {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(new Float32Array(corners), 3));
    g.computeVertexNormals();
    m.part(g, color, 0, 0, 0);
  };
  PAINT.forEach((color, k) => {
    const corners: number[] = [];
    for (const side of [1, -1])
      for (let i = 0; i < steps; i++) {
        const a = rings[i],
          b = rings[i + 1];
        const p = [
          [side * a.points[k][0], a.points[k][1], a.z],
          [side * a.points[k + 1][0], a.points[k + 1][1], a.z],
          [side * b.points[k + 1][0], b.points[k + 1][1], b.z],
          [side * b.points[k][0], b.points[k][1], b.z],
        ];
        for (const n of side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) corners.push(...p[n]);
      }
    surface(corners, color);
  });
  // The flat stern, closed from the keel to the rim, with an outer and an inner face.
  const outer = rings[0].points.slice(0, 5);
  for (const inside of [false, true]) {
    const z = -HULL.halfLength + (inside ? 0.05 : 0);
    for (let k = 0; k < 4; k++) {
      const corners: number[] = [];
      const [x0, y0] = outer[k],
        [x1, y1] = outer[k + 1];
      const p = [
        [-x0, y0, z],
        [x0, y0, z],
        [x1, y1, z],
        [-x1, y1, z],
      ];
      for (const n of inside ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) corners.push(...p[n]);
      surface(corners, inside ? PAINT[5] : PAINT[k]);
    }
  }
  for (const [z, w] of [
    [-1.05, 1.02],
    [-0.1, 1.16],
    [0.75, 0.86],
  ])
    m.part(new T.BoxGeometry(w, 0.045, 0.26), 0xdda765, 0, 0.29, z);
  for (const s of [-1, 1]) {
    const oar = new T.CylinderGeometry(0.022, 0.022, 1.9, 8).rotateX(Math.PI / 2);
    m.part(oar, 0xe3bd85, s * 0.2, 0.34, -0.05);
    m.part(new T.BoxGeometry(0.13, 0.02, 0.42), 0xe3bd85, s * 0.2, 0.34, 0.95);
  }
  return m.mesh();
}
