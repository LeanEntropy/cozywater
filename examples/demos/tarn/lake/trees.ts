import * as T from "three";

// Firs as folded, vertex-painted meshes. Every variant comes in three levels
// of detail drawn from one seeded stream, so a far tree keeps the silhouette
// of its near form. Coordinates are in tree heights,
// built Z-up and turned Y-up on export.
type Tint = readonly [number, number, number];
type Point = readonly [number, number, number, number, number, number];
type V = T.Vector3;
const tau = Math.PI * 2;

class Shape {
  private readonly data: number[] = [];
  private readonly paint: number[] = [];
  point(p: V, c: Tint, k = 1): Point {
    return [p.x, p.z, -p.y, c[0] * k, c[1] * k, c[2] * k];
  }
  tri(...corners: [Point, Point, Point]) {
    for (const p of corners) {
      this.data.push(p[0], p[1], p[2]);
      this.paint.push(p[3], p[4], p[5]);
    }
  }
  quad(a: Point, b: Point, c: Point, d: Point) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }
  tube(a: V, b: V, r: number, t: number, c: Tint, n: number) {
    const axis = b.clone().sub(a).normalize();
    const u = new T.Vector3(axis.z, axis.x, axis.y).cross(axis);
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0).cross(axis);
    u.normalize();
    const v = axis.clone().cross(u);
    const ring = (at: V, w: number) =>
      Array.from({ length: n }, (_, i) => {
        const angle = (i * tau) / n;
        const p = at
          .clone()
          .addScaledVector(u, w * Math.cos(angle))
          .addScaledVector(v, w * Math.sin(angle));
        return this.point(p, c);
      });
    const lo = ring(a, r),
      hi = ring(b, t);
    for (let i = 0; i < n; i++) {
      const j = (i + n - 1) % n;
      this.quad(lo[j], lo[i], hi[i], hi[j]);
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.data, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.paint, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function stream(seed: number) {
  return (lo: number, hi: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return lo + ((hi - lo) * seed) / 4294967296;
  };
}

// Staggered whorls of folded, trailing sprays over a tapered leader.
function fir(variant: number, level: number) {
  const rand = stream(407 + variant * 31);
  const m = new Shape();
  const bark: Tint = [0.1, 0.055, 0.032];
  const stem = [
    [-0.03, 0.021],
    [0.22, 0.014],
    [1.02, 0.002],
  ];
  const sides = [8, 5, 3][level];
  for (let i = level === 2 ? 1 : 0; i < 2; i++) {
    const [z0, r0] = level === 2 ? stem[0] : stem[i];
    const [z1, r1] = stem[i + 1];
    m.tube(new T.Vector3(0, 0, z0), new T.Vector3(0, 0, z1), r0, r1, bark, sides);
  }
  const layers = 13;
  const profile = [
    [0, 0.009],
    [0.31, 0.234],
    [0.57, 0.175],
    [0.82, 0.138],
    [1, 0.006],
  ];
  const kept = level ? [0, 1, 4] : [0, 1, 2, 3, 4];
  // The far form keeps every other whorl and lets its few sprays fill the gaps.
  const wide = [1, 1.12, 2.4][level];
  const drop = [1, 1, 1.9][level];
  const reach = level === 2 ? 0.1 : 0;
  for (let layer = 0; layer < layers; layer++) {
    const t = layer / (layers - 1);
    const z = 1 - (0.74 - 0.025 * variant) * (1 - t) ** 1.16;
    const radius = (0.232 - 0.016 * variant) * (1 - 0.87 * t ** 1.35);
    for (let j = 0; j < 9; j++) {
      const a = (j * tau) / 9 + layer * 2.4 + rand(-0.14, 0.14);
      const length = radius * rand(0.77, 1.12);
      const base = z + rand(-0.03, 0.03) * (1 - 0.85 * t);
      const k = rand(0.74, 1.24) * (0.75 + 0.46 * t);
      const sag = rand(0.27, 0.43);
      const rows = profile.map(([u, w]) =>
        [-1, 0, 1].map((side) => {
          const lobe = Math.abs(side) * w;
          const x = length * (u + lobe * rand(0.08, 0.64));
          const y = length * w * side * rand(0.78, 1.23) * wide;
          const h =
            base -
            drop * length * (sag * u * (1.65 - 0.65 * u) + lobe * rand(0.48, 1.16)) -
            reach * u;
          // Blue-green needles, lighter towards the growing tip and along the rib.
          const b = k * (0.5 + 0.72 * u + 0.12 * (1 - Math.abs(side)));
          const p = new T.Vector3(
            x * Math.cos(a) - y * Math.sin(a),
            x * Math.sin(a) + y * Math.cos(a),
            h,
          );
          return m.point(p, [0.034, 0.071, 0.05], b);
        }),
      );
      if (level === 2) {
        const [root, widest, , , tip] = rows;
        if (layer % 2 || j % 2) continue;
        m.tri(root[1], widest[0], widest[2]);
        m.tri(widest[0], tip[1], widest[2]);
        continue;
      }
      for (let r = 1; r < kept.length; r++) {
        const lo = rows[kept[r - 1]],
          hi = rows[kept[r]];
        if (level) m.quad(lo[0], hi[0], hi[2], lo[2]);
        else for (const i of [0, 1]) m.quad(lo[i], hi[i], hi[i + 1], lo[i + 1]);
      }
    }
  }
  return m.geometry();
}

export type Species = "fir";
export interface ForestDetail {
  /** Distances from the eye at which a tree drops to its middle and far forms. */
  near: number;
  far: number;
  /** Levels the mirror gives up relative to the main view. */
  mirror: 0 | 1 | 2;
}

interface Stand {
  name: Species;
  forms: T.BufferGeometry[];
  matrices: number[];
  colours: number[];
  level: Uint8Array;
  main: T.InstancedMesh[];
  mirror: T.InstancedMesh[];
}

// One instanced draw per variant form. Trees move between the forms of their
// stand as the eye travels, each on its own distance, so no grove changes at once.
export function forest(scene: T.Scene, detail: ForestDetail, mirrorLayer: number) {
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  const stands = new Map<string, Stand>();
  function plant(name: Species, variant: number, matrix: T.Matrix4, colour: T.Color) {
    const key = `${name}${variant}`;
    let stand = stands.get(key);
    if (!stand) {
      const forms = [0, 1, 2].map((level) => fir(variant, level));
      stand = {
        name,
        forms,
        matrices: [],
        colours: [],
        level: new Uint8Array(),
        main: [],
        mirror: [],
      };
      stands.set(key, stand);
    }
    stand.matrices.push(...matrix.elements);
    stand.colours.push(colour.r, colour.g, colour.b);
  }
  function grow() {
    for (const stand of stands.values()) {
      const count = stand.colours.length / 3;
      stand.level = new Uint8Array(count).fill(255);
      const make = (level: number, mirrored: boolean) => {
        const mesh = new T.InstancedMesh(stand.forms[level], material, count);
        mesh.name = stand.name;
        mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3);
        mesh.count = 0;
        mesh.visible = false;
        // The members change as the eye moves; their bounds would go stale.
        mesh.frustumCulled = false;
        if (mirrored) mesh.layers.set(mirrorLayer);
        else {
          mesh.receiveShadow = true;
          mesh.castShadow = level < 2;
          if (!detail.mirror) mesh.layers.enable(mirrorLayer);
        }
        scene.add(mesh);
        return mesh;
      };
      stand.main = [0, 1, 2].map((level) => make(level, false));
      if (detail.mirror) stand.mirror = [1, 2].map((level) => make(level, true));
    }
  }
  function fill(stand: Stand, mesh: T.InstancedMesh, take: (level: number) => boolean) {
    const placed = mesh.instanceMatrix.array;
    const tint = mesh.instanceColor?.array;
    if (!tint) return;
    let n = 0;
    for (let i = 0; i < stand.level.length; i++) {
      if (!take(stand.level[i])) continue;
      for (let k = 0; k < 16; k++) placed[n * 16 + k] = stand.matrices[i * 16 + k];
      for (let k = 0; k < 3; k++) tint[n * 3 + k] = stand.colours[i * 3 + k];
      n++;
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  const last = new T.Vector3(Number.NaN);
  /** Sort every tree into the form its distance from the eye calls for. */
  function update(eye: T.Vector3) {
    if (Math.hypot(eye.x - last.x, eye.z - last.z) < 2) return;
    last.copy(eye);
    for (const stand of stands.values()) {
      let changed = false;
      for (let i = 0; i < stand.level.length; i++) {
        const d = Math.hypot(
          eye.x - stand.matrices[i * 16 + 12],
          eye.z - stand.matrices[i * 16 + 14],
        );
        const was = stand.level[i];
        // A tree keeps its form until it is clearly past the boundary.
        const near = detail.near * (was === 0 ? 1.1 : 1);
        const far = detail.far * (was === 2 ? 1 : 1.1);
        const level = d < near ? 0 : d < far ? 1 : 2;
        if (level === was) continue;
        stand.level[i] = level;
        changed = true;
      }
      if (!changed) continue;
      stand.main.forEach((mesh, level) => {
        fill(stand, mesh, (l) => l === level);
      });
      stand.mirror.forEach((mesh, i) => {
        fill(stand, mesh, (l) => Math.min(2, l + detail.mirror) === i + 1);
      });
    }
  }
  return { plant, grow, update };
}
