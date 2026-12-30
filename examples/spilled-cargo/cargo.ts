import * as T from "three";
import { crate, Model } from "../props";

/** Sizes in metres at scale 1. `size` is the reach of the farthest corner and `probe` how far from
 * the middle the height is read. `lift` raises the middle out of the water, for an empty piece and
 * a full one. `ease` is how fast it follows the waves, `tilt` how much of their slope it takes. */
export const kinds = {
  crate: { size: 0.81, probe: 0.4, lift: [0.09, -0.05], ease: 0.09, tilt: 0.8 },
  barrel: { size: 0.61, probe: 0.42, lift: [0.07, -0.04], ease: 0.14, tilt: 0.9 },
  plank: { size: 0.97, probe: 0.6, lift: [0.012, 0.004], ease: 0.3, tilt: 1 },
};
/** Radius of a barrel at its thickest. */
export const BARREL = 0.33;
export type Kind = keyof typeof kinds;
export interface Item {
  kind: Kind;
  /** its number among the items of its kind */
  index: number;
  home: { x: number; z: number };
  yaw: number;
  scale: number;
  /** 0 empty to 1 full: a full piece lies deeper and answers the waves later */
  load: number;
  phase: number;
  tint: T.Color;
}

/** A barrel on its side, along Z. */
function barrel() {
  const m = new Model();
  const radius = (z: number) => BARREL - 0.27 * z * z;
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

/** Room for the small differences in how two neighbours drift. */
const GAP = 0.6;

/** Places items one after the other, each as near to the middle as it fits. None starts right
 * behind another as seen from `eye`, which would look like a stack. */
export function spill(count: number, eye: T.Vector3): Item[] {
  const rand = T.MathUtils.seededRandom;
  rand(67);
  const items: Item[] = [];
  const seen: { ray: T.Vector3; radius: number }[] = [];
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
      if (!crowded(x, z)) continue;
      if (
        items.some(
          (o) => Math.hypot(o.home.x - x, o.home.z - z) < size + kinds[o.kind].size * o.scale + GAP,
        )
      )
        continue;
      const ray = new T.Vector3(x, 0, z).sub(eye);
      const radius = (0.28 * scale) / ray.length();
      ray.normalize();
      if (seen.some((o) => o.ray.distanceTo(ray) < o.radius + radius)) continue;
      seen.push({ ray, radius });
      const tint = new T.Color().setHSL(0.09, 0.25, 0.72 + 0.28 * rand());
      const yaw = rand() * 2 * Math.PI;
      items.push({
        kind,
        index: total[kind]++,
        home: { x, z },
        yaw,
        scale,
        load: rand(),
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
