import * as T from "three";
import { Model } from "../props";

/** The quay as the water sees it (m). It stands on the beach, which goes on under it. */
export const QUAY = { x: 6.5, z: -2.25, halfWidth: 1.8, halfLength: 7.75, top: 0.82 };

/** Colour of stone or wood that the tide covers: weed below, a dark wet band, then dry. */
function tideMark(y: number, dry: T.Color, shade: number) {
  const c = dry.clone();
  if (y < -0.18) c.lerp(new T.Color("#3d5236"), 0.8);
  else if (y < 0.1) c.lerp(new T.Color("#4a4a3c"), 0.62);
  return c.multiplyScalar(shade).getHex();
}

export function quay() {
  const m = new Model();
  const rand = T.MathUtils.seededRandom;
  rand(12);
  const { x, z, halfWidth: w, halfLength: l, top } = QUAY;
  const row = 0.28,
    stone = new T.Color("#b3a994");
  m.part(new T.BoxGeometry(2 * w - 0.12, 3, 2 * l - 0.12), 0x55524a, x, top - 1.6, z);
  // Courses of stone on the three sides in the water.
  for (let j = 0; j < 7; j++) {
    const y = top - 0.12 - (j + 0.5) * row;
    const face = (length: number, place: (s: number, size: number) => void) => {
      let s = -length;
      while (s < length) {
        const size = Math.min(0.5 + rand() * 0.35, length - s);
        if (size > 0.05) place(s + size / 2, size - 0.025);
        s += size;
      }
    };
    const color = () => tideMark(y, stone, 0.84 + 0.26 * rand());
    face(l, (s, size) => {
      for (const side of [-1, 1])
        m.part(
          new T.BoxGeometry(0.2 + 0.05 * rand(), row - 0.025, size),
          color(),
          x + side * (w - 0.1),
          y,
          z + s,
        );
    });
    face(w, (s, size) => {
      m.part(new T.BoxGeometry(size, row - 0.025, 0.24), color(), x + s, y, z + l - 0.1);
    });
  }
  for (let i = 0; i < 13; i++)
    for (let k = 0; k < 3; k++)
      m.part(
        new T.BoxGeometry((2 * w + 0.1) / 3 - 0.02, 0.12, (2 * l) / 13 - 0.02),
        stone
          .clone()
          .multiplyScalar(0.98 + 0.2 * rand())
          .getHex(),
        x + ((k - 1) * (2 * w + 0.1)) / 3,
        top - 0.06,
        z - l + ((i + 0.5) * 2 * l) / 13,
      );
  ladder(m, x - w - 0.09, 3.1);
  for (const at of [1.2, 4.6]) bollard(m, x - w + 0.35, at);
  goods(m);
  return m;
}

function ladder(m: Model, x: number, z: number) {
  const iron = new T.Color("#6a5648");
  for (let y = -1; y < QUAY.top + 0.3; y += 0.1)
    for (const s of [-1, 1])
      m.part(new T.BoxGeometry(0.05, 0.1, 0.05), tideMark(y, iron, 1), x, y, z + s * 0.2);
  for (let y = -0.9; y < QUAY.top; y += 0.22)
    m.part(new T.BoxGeometry(0.045, 0.045, 0.4), tideMark(y, iron, 1.1), x, y, z);
}

function bollard(m: Model, x: number, z: number) {
  m.part(new T.CylinderGeometry(0.09, 0.12, 0.3, 12), 0x2f3a40, x, QUAY.top + 0.15, z);
  m.part(new T.CylinderGeometry(0.15, 0.13, 0.09, 12), 0x2f3a40, x, QUAY.top + 0.33, z);
}

function goods(m: Model) {
  const { top } = QUAY;
  const barrel = (x: number, z: number) => {
    m.part(new T.CylinderGeometry(0.24, 0.24, 0.62, 14), 0x9a5f36, x, top + 0.31, z);
    for (const y of [0.13, 0.49])
      m.part(new T.CylinderGeometry(0.255, 0.255, 0.05, 14), 0x3c4448, x, top + y, z);
  };
  barrel(7.7, 2.6);
  barrel(7.3, 3.15);
  // Lobster pots: slats round a dark net.
  for (const [x, y, z] of [
    [7.5, 0, 0.6],
    [7.5, 0, 1.4],
    [7.5, 0.4, 1],
  ]) {
    m.part(new T.BoxGeometry(0.72, 0.32, 0.48), 0x35505a, x, top + y + 0.2, z);
    for (let i = -2; i <= 2; i++)
      m.part(new T.BoxGeometry(0.05, 0.38, 0.54), 0xc38a4e, x + i * 0.17, top + y + 0.2, z);
  }
  // A lamp at the head of the quay.
  m.part(new T.CylinderGeometry(0.045, 0.07, 2.1, 8), 0x2f3a40, 7.6, top + 1.05, 4.9);
  m.part(new T.BoxGeometry(0.26, 0.34, 0.26), 0xffe0a0, 7.6, top + 2.24, 4.9);
  m.part(new T.ConeGeometry(0.27, 0.2, 4).rotateY(Math.PI / 4), 0x2f3a40, 7.6, top + 2.5, 4.9);
}

/** A mooring post. The staff has a mark every 10 cm, so the level can be read off it. */
export function post(m: Model, x: number, z: number, foot: number, top: number, staff = false) {
  const wood = new T.Color("#9a6b45");
  const step = 0.1;
  for (let y = foot; y < top; y += step)
    m.part(
      new T.CylinderGeometry(0.13, 0.13, step, 14),
      tideMark(y + step / 2, wood, 1),
      x,
      y + step / 2,
      z,
    );
  m.part(new T.CylinderGeometry(0.1, 0.145, 0.07, 14), 0xc99d6b, x, top + 0.03, z);
  if (!staff) return;
  m.part(new T.BoxGeometry(0.2, 1.4, 0.03), 0xf6f1e4, x, 0.12, z + 0.145);
  for (let i = 0; i < 14; i++) {
    const long = i % 5 === 3;
    m.part(
      new T.BoxGeometry(long ? 0.18 : 0.1, 0.05, 0.034),
      long ? 0xc2402c : 0x24333b,
      x - (long ? 0 : 0.04),
      -0.55 + i * 0.1,
      z + 0.147,
    );
  }
}

/** A red and white buoy, origin at its waterline. */
export function buoy() {
  const m = new Model();
  m.part(new T.SphereGeometry(0.3, 20, 14), 0xc9402b, 0, 0.06, 0);
  m.part(new T.CylinderGeometry(0.285, 0.302, 0.1, 20), 0xf6efe2, 0, 0.12, 0);
  m.part(new T.CylinderGeometry(0.03, 0.04, 0.5, 8), 0x2f3a40, 0, 0.55, 0);
  m.part(new T.ConeGeometry(0.1, 0.16, 8), 0xf6efe2, 0, 0.84, 0);
  return m.mesh();
}
