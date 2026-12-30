import * as T from "three";
import { crate, Model } from "../props";

/** `size` is the free space an item needs around its middle (m), `probe` how far from the middle
 * its height is read. `lift` raises it out of the water. A lower `ease` makes it feel heavier. */
export const kinds = {
  crate: { size: 0.78, probe: 0.4, lift: 0.06, ease: 0.11, rings: true },
  barrel: { size: 0.68, probe: 0.42, lift: 0.05, ease: 0.15, rings: true },
  plank: { size: 1.02, probe: 0.6, lift: 0.02, ease: 0.24, rings: false },
};
export type Kind = keyof typeof kinds;
export interface Item {
  kind: Kind;
  /** its number among the items of its kind */
  index: number;
  home: { x: number; z: number };
  yaw: number;
  scale: number;
  phase: number;
  tint: T.Color;
}

/** A barrel on its side, along Z. */
function barrel() {
  const m = new Model();
  const radius = (z: number) => 0.33 - 0.27 * z * z;
  const staves = 14;
  for (let i = 0; i < staves; i++) {
    const outline = Array.from({ length: 7 }, (_, k) => {
      const z = -0.5 + k / 6;
      return new T.Vector2(radius(z), z);
    });
    const width = (2 * Math.PI) / staves;
    const stave = new T.LatheGeometry(outline, 2, i * width, width).rotateX(Math.PI / 2);
    m.part(stave, [0xb8763f, 0xa96735, 0xc28048, 0x9f5f33][(i * 5) % 4], 0, 0, 0);
  }
  for (const z of [-0.43, -0.19, 0.19, 0.43]) {
    const r = radius(z) + 0.012;
    m.part(new T.CylinderGeometry(r, r, 0.06, 28, 1, true).rotateX(Math.PI / 2), 0x4b5661, 0, 0, z);
  }
  for (const side of [-1, 1]) {
    const lid = new T.CircleGeometry(0.265, 24).rotateY(side > 0 ? 0 : Math.PI);
    m.part(lid, 0x8d5730, 0, 0, side * 0.47);
  }
  return m.mesh();
}

function plank() {
  const m = new Model();
  m.part(new T.BoxGeometry(0.27, 0.075, 1.9), 0xc98f57, 0, 0, 0);
  for (const z of [-0.8, 0.8])
    for (const x of [-0.07, 0.07])
      m.part(new T.CylinderGeometry(0.014, 0.014, 0.01, 6), 0x3f4850, x, 0.041, z);
  return m.mesh();
}

/** Open lanes between loose groups. */
const crowded = (x: number, z: number) =>
  Math.sin(0.62 * x + 0.9) * Math.sin(0.55 * z - 0.4) + 0.5 * Math.sin(0.31 * (x - z)) > -0.12;

/** Places items one after the other, each as near to the middle as it fits without touching. */
export function spill(count: number): Item[] {
  const rand = T.MathUtils.seededRandom;
  rand(8);
  const items: Item[] = [];
  const total = { crate: 0, barrel: 0, plank: 0 };
  let reach = 2;
  while (items.length < count) {
    const pick = rand();
    const kind: Kind = pick < 0.42 ? "crate" : pick < 0.74 ? "barrel" : "plank";
    const scale = 0.72 + 0.32 * rand();
    const size = kinds[kind].size * scale;
    for (;;) {
      const turn = rand() * 2 * Math.PI,
        r = reach * Math.sqrt(rand());
      const x = r * Math.cos(turn),
        z = r * Math.sin(turn);
      reach += 0.008;
      const touches = (o: Item) =>
        Math.hypot(o.home.x - x, o.home.z - z) < size + kinds[o.kind].size * o.scale + 0.15;
      if (!crowded(x, z) || items.some(touches)) continue;
      const tint = new T.Color().setHSL(0.09, 0.25, 0.72 + 0.28 * rand());
      const yaw = rand() * 2 * Math.PI;
      items.push({
        kind,
        index: total[kind]++,
        home: { x, z },
        yaw,
        scale,
        phase: rand() * 6.3,
        tint,
      });
      break;
    }
  }
  return items;
}

/** One instanced mesh per kind: the whole cargo takes three draw calls. */
export function meshes(items: readonly Item[]) {
  const models = { crate: crate(), barrel: barrel(), plank: plank() };
  models.crate.geometry.scale(0.68, 0.68, 0.68);
  const make = (kind: Kind) => {
    const own = items.filter((item) => item.kind === kind);
    const mesh = new T.InstancedMesh(models[kind].geometry, models[kind].material, own.length);
    for (const item of own) mesh.setColorAt(item.index, item.tint);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    // The items move, so bounds worked out once would be wrong.
    mesh.frustumCulled = false;
    return mesh;
  };
  return { crate: make("crate"), barrel: make("barrel"), plank: make("plank") };
}
