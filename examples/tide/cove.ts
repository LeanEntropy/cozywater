import * as T from "three";
import type { Model } from "../props";

/** Height (m) of the sand and the grass behind it. The beach falls 8 cm a metre. */
export function ground(x: number, z: number) {
  const { smoothstep } = T.MathUtils;
  const bend = 1.6 * Math.sin(0.32 * x + 0.6) + 0.5 * Math.sin(0.83 * x);
  const sides = 7 * smoothstep(-x, 9, 17) - 5 * smoothstep(x, 11, 20);
  const beach = 0.08 * (-z - 1 + bend + sides) - 0.1 * Math.max(0, z - 7);
  const hills = 0.75 + 0.2 * Math.sin(0.23 * x + 1) + 0.12 * Math.sin(0.51 * x);
  return Math.max(
    -3,
    beach + 1.5 * smoothstep(beach, 0.75, 1.5) + 5.5 * hills * smoothstep(beach, 1.1, 3),
  );
}

/** Paints grass over the sand above the reach of the water. */
export function meadow(terrain: T.Mesh) {
  const { position, color } = terrain.geometry.attributes;
  const grass = new T.Color("#7fa04a"),
    deep = new T.Color("#4f7f3f"),
    c = new T.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const edge = y + 0.09 * Math.sin(1.7 * x + z) + 0.07 * Math.sin(2.9 * z - x);
    const share = T.MathUtils.smoothstep(edge, 0.68, 0.95);
    if (!share) continue;
    const patch = 0.5 + 0.5 * Math.sin(0.7 * x + 1.3 * Math.sin(0.5 * z));
    const tint = grass.clone().lerp(deep, 0.6 * patch);
    c.setRGB(color.getX(i), color.getY(i), color.getZ(i)).lerp(tint, share);
    color.setXYZ(i, c.r, c.g, c.b);
  }
  color.needsUpdate = true;
}

function pine(m: Model, x: number, z: number, h: number, rand: () => number) {
  const y = ground(x, z);
  m.part(new T.CylinderGeometry(h * 0.02, h * 0.045, h * 0.5, 8), 0x744229, x, y + h * 0.2, z);
  for (let i = 0; i < 5; i++) {
    const r = h * (0.27 - i * 0.045);
    m.part(
      new T.ConeGeometry(r, h * 0.32, 9).rotateY(rand() * 6),
      [0x174b3a, 0x1f5f45, 0x2f7349, 0x478348, 0x6b9d49][i],
      x,
      y + h * (0.36 + i * 0.135),
      z,
    );
  }
}

function tuft(m: Model, x: number, z: number, size: number, rand: () => number) {
  const y = ground(x, z);
  for (let j = 0; j < 7; j++) {
    const a = rand() * 6.28,
      lean = 0.2 + rand() * 0.35,
      h = size * (0.6 + rand() * 0.6);
    m.part(
      new T.ConeGeometry(0.045 * size, h, 4).rotateZ(-lean).rotateY(-a),
      [0x8aa64a, 0xb9b552, 0x567f3b][j % 3],
      x + 0.2 * size * Math.cos(a),
      y + h * 0.42,
      z + 0.2 * size * Math.sin(a),
    );
  }
}

function cottage(m: Model, x: number, z: number) {
  const y = ground(x, z) - 0.2;
  m.part(new T.BoxGeometry(3.6, 2.1, 2.6), 0xf4ead6, x, y + 1.05, z);
  m.part(new T.BoxGeometry(3.7, 0.35, 2.7), 0x9b948a, x, y + 0.2, z);
  const gable = new T.Shape([
    new T.Vector2(-1.3, 0),
    new T.Vector2(1.3, 0),
    new T.Vector2(0, 1.25),
  ]);
  const wall = new T.ExtrudeGeometry(gable, { depth: 3.58, bevelEnabled: false });
  m.part(wall.rotateY(Math.PI / 2), 0xf4ead6, x - 1.79, y + 2.1, z);
  for (const s of [-1, 1])
    m.part(
      new T.BoxGeometry(4.1, 0.12, 2.05).rotateX(s * 0.766),
      0xb4492f,
      x,
      y + 2.72,
      z + s * 0.72,
    );
  m.part(new T.BoxGeometry(0.5, 1.2, 0.5), 0x9b6a55, x + 1.1, y + 3.3, z - 0.3);
  m.part(new T.BoxGeometry(0.75, 1.5, 0.08), 0x3f6f86, x - 0.2, y + 0.95, z + 1.32);
  for (const s of [-1.2, 0.95]) {
    m.part(new T.BoxGeometry(0.72, 0.72, 0.06), 0xffffff, x + s, y + 1.3, z + 1.31);
    m.part(new T.BoxGeometry(0.56, 0.56, 0.08), 0x4b6f80, x + s, y + 1.3, z + 1.32);
  }
}

/** The cottage, pines and plants on the grass. */
export function planting(m: Model) {
  const rand = T.MathUtils.seededRandom;
  rand(33);
  cottage(m, 1.6, -15.5);
  for (const [x, z, h] of [
    [-4.5, -16, 5.2],
    [-6.6, -14.5, 4.1],
    [-3, -19, 6],
    [5.6, -17.5, 5.6],
    [7.4, -16.2, 4.2],
    [11, -19, 6],
    [14, -17.5, 5],
    [-11.5, -11, 4.6],
    [-14, -8, 5.6],
    [-13, -13, 5.4],
    [-17, -10, 6],
  ])
    pine(m, x, z, h, rand);
  // A wood along the ridge.
  for (let i = 0; i < 90; i++)
    pine(m, rand() * 74 - 37, -23 - rand() * 13, 3.6 + rand() * 3.2, rand);
  for (let i = 0; i < 520; i++) {
    const x = rand() * 34 - 18,
      z = rand() * 18 - 18,
      y = ground(x, z);
    if (y < 0.62 || (Math.abs(x - 6.5) < 2.4 && z > -10)) continue;
    tuft(m, x, z, 0.35 + rand() * 0.45, rand);
    if (i % 5) continue;
    m.part(
      new T.IcosahedronGeometry(0.07, 0),
      [0xf3e08a, 0xf2f0ea, 0xe58a9b][i % 3],
      x + 0.2,
      y + 0.32,
      z,
    );
  }
}
