import * as T from "three";

/** Half the length and half the width (m). */
export const HULL = { halfLength: 1.7, halfWidth: 0.68 };

const WALL = 0.06;
const STATIONS = 28;
const RIBS = 16;

/** Half width, rim height and keel depth at a point from stern (0) to bow (1). */
function section(t: number) {
  const stern = 0.8 + 0.2 * T.MathUtils.smoothstep(t, 0, 0.4);
  const bow = 1 - Math.max(0, (t - 0.35) / 0.65) ** 2.3;
  return {
    half: HULL.halfWidth * stern * bow,
    rim: 0.34 + 0.16 * t ** 3,
    keel: -0.26 + 0.2 * Math.max(0, (t - 0.6) / 0.4) ** 2,
  };
}

/** An open rowing boat, floor below the waterline. Its bow points along +Z. */
export function rowingBoat() {
  const boat = new T.Group();
  const add = (geometry: T.BufferGeometry, color: string) => {
    const mesh = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ color, roughness: 0.75, side: T.DoubleSide }),
    );
    boat.add(mesh);
    return mesh;
  };

  // One curved skin. The inner one is a wall's thickness smaller, up to the same rim.
  const skin = (inset: number) => {
    const points: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= STATIONS; i++) {
      const t = T.MathUtils.lerp(inset / 3, 1 - 0.4 * inset, i / STATIONS);
      const { half, rim, keel } = section(t);
      for (let j = 0; j <= RIBS; j++) {
        const angle = (j / RIBS - 0.5) * Math.PI;
        const x = Math.max(0, half - inset) * Math.sin(angle);
        const y = rim - (rim - keel - inset) * Math.max(0, Math.cos(angle)) ** 0.7;
        points.push(x, y, (2 * t - 1) * HULL.halfLength);
        const a = i * (RIBS + 1) + j;
        if (i < STATIONS && j < RIBS)
          index.push(a, a + 1, a + RIBS + 1, a + 1, a + RIBS + 2, a + RIBS + 1);
      }
    }
    // The flat stern closes the first section.
    for (let j = 1; j < RIBS; j++) index.push(0, j + 1, j);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    geometry.setIndex(index);
    // Separate triangles keep the stern's edge sharp.
    const flat = geometry.toNonIndexed();
    flat.computeVertexNormals();
    return flat;
  };
  add(skin(0), "#2f6f73");
  add(skin(WALL), "#d9a566");

  // A rail covers the edge between the two skins.
  const edge: T.Vector3[] = [];
  const side = (sign: number, i: number) => {
    const { half, rim } = section(i / STATIONS);
    const z = ((2 * i) / STATIONS - 1) * HULL.halfLength;
    edge.push(new T.Vector3(sign * (half - WALL / 2), rim, z));
  };
  for (let i = 0; i < STATIONS; i++) side(1, i);
  edge.push(new T.Vector3(0, section(1).rim, HULL.halfLength));
  for (let i = STATIONS - 1; i >= 0; i--) side(-1, i);
  const rail = new T.CatmullRomCurve3(edge, true, "catmullrom", 0.1);
  add(new T.TubeGeometry(rail, 160, 0.045, 8, true), "#f3ead6");

  for (const [z, width] of [
    [-0.95, 1.12],
    [-0.05, 1.22],
    [0.8, 0.74],
  ] as const)
    add(new T.BoxGeometry(width, 0.05, 0.26), "#a8683a").position.set(0, 0.16, z);
  return boat;
}

/**
 * An invisible lid just under the rim, from the middle of one wall to the middle of the other.
 * It writes only depth, after the boat (renderOrder 0) and before the water (renderOrder 1),
 * so the water behind it is not drawn.
 */
export function lid() {
  const points: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= STATIONS; i++) {
    const t = T.MathUtils.lerp(0.01, 1, i / STATIONS);
    const { half, rim } = section(t);
    const x = Math.max(0, half - WALL / 2);
    const z = (2 * t - 1) * HULL.halfLength;
    points.push(-x, rim - 0.02, z, x, rim - 0.02, z);
    const a = 2 * i;
    // Faces up: seen from below, the lid hides nothing.
    if (i < STATIONS) index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setIndex(index);
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ colorWrite: false }));
  mesh.renderOrder = 0.5;
  return mesh;
}
