import * as T from "three";
import { Model } from "../../props";

export function duckling() {
  const m = new Model();
  function oval(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    m.part(new T.SphereGeometry(1, 20, 14).scale(w, h, d), color, x, y, z);
  }
  oval(0, 0.08, 0, 0.34, 0.29, 0.46, 0xffb526);
  oval(0, 0.4, 0.22, 0.295, 0.287, 0.29, 0xffcf39);
  oval(0, 0.34, 0.51, 0.148, 0.052, 0.137, 0xef631e);
  oval(0, 0.19, -0.39, 0.14, 0.1, 0.155, 0xffc839);
  for (const s of [-1, 1]) {
    oval(0.146 * s, -0.18, 0.154, 0.108, 0.045, 0.17, 0xe7631b);
    oval(0.283 * s, 0.12, -0.05, 0.104, 0.17, 0.28, 0xf99a19);
    oval(0.159 * s, 0.445, 0.454, 0.044, 0.055, 0.04, 0x271c29);
    oval(0.159 * s, 0.46, 0.49, 0.012, 0.014, 0.011, 0xfffaf0);
  }
  return m.mesh();
}

export function raft() {
  const m = new Model();
  for (let i = -2; i <= 2; i++) {
    m.part(
      new T.CylinderGeometry(0.153, 0.153, 2.08, 12).rotateX(Math.PI / 2),
      i % 2 ? 0x994f2f : 0xb96836,
      i * 0.31,
      0,
      0,
    );
    for (const s of [-1, 1]) {
      m.part(
        new T.CylinderGeometry(0.125, 0.125, 0.012, 12).rotateX(Math.PI / 2),
        0xf5bb70,
        i * 0.31,
        0,
        s * 1.04,
      );
      for (let j = 0; j < 3; j++)
        m.part(
          new T.TorusGeometry(0.157, 0.022, 6, 16),
          0xedb965,
          i * 0.31,
          0,
          s * (0.78 + j * 0.04),
        );
    }
  }
  for (let i = -2; i <= 2; i++)
    m.part(new T.BoxGeometry(1.52, 0.075, 0.274), i % 2 ? 0xe6974f : 0xd58745, 0, 0.17, 0.29 * i);
  return m.mesh();
}

export function reeds(m: Model, height: (x: number, z: number) => number) {
  const rand = T.MathUtils.seededRandom;
  rand(94);
  for (let i = 0; i < 215; i++) {
    const x = rand() * 19 - 9.5,
      z = rand() * 6 - 5,
      y = height(x, z);
    if (y < -0.05 || y > 1.15 || (z > -1.6 && Math.abs(x + 2) < 1.65)) continue;
    for (let j = 0; j < 16; j++) {
      const a = rand() * 6.28,
        r = rand() * 0.4,
        h = 0.26 + rand() * 0.52;
      m.part(
        new T.ConeGeometry(0.058, h, 4).rotateZ(-r * 1.7).rotateY(-a),
        [0x769343, 0xc0b434, 0x456934][j % 3],
        x + r * Math.cos(a),
        y + h * 0.36 - 0.06,
        z + r * Math.sin(a),
      );
    }
    if (i % 3) continue;
    m.part(new T.CylinderGeometry(0.018, 0.025, 0.97, 6), 0x778337, x, y + 0.42, z);
    m.part(new T.CylinderGeometry(0.048, 0.05, 0.23, 8), 0x86422a, x, y + 0.87, z);
  }
}
