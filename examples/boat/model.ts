import * as T from "three";

/** Half the length and half the width at the waterline (m). */
export const HULL = { halfLength: 1.9, halfWidth: 0.72 };

/** A small motor boat from plain shapes. Its bow points along +Z. */
export function boat(hull = "#27406b", roof = "#c8412f") {
  const group = new T.Group();
  const add = (geometry: T.BufferGeometry, color: string) => {
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color, roughness: 0.6 }));
    group.add(mesh);
    return mesh;
  };
  const deck = (scale: number, bottom: number, height: number, color: string) => {
    const w = HULL.halfWidth * scale,
      l = HULL.halfLength * scale;
    const outline = new T.Shape();
    outline.moveTo(-w * 0.86, -l);
    outline.lineTo(w * 0.86, -l);
    outline.bezierCurveTo(w, -l * 0.3, w * 1.05, l * 0.45, 0, l);
    outline.bezierCurveTo(-w * 1.05, l * 0.45, -w, -l * 0.3, -w * 0.86, -l);
    const mesh = add(
      new T.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false, curveSegments: 16 }),
      color,
    );
    // The outline is drawn from above, so its y becomes the boat's length.
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = bottom + height;
  };
  deck(1, -0.35, 0.5, hull);
  deck(1, 0.15, 0.4, "#f3ead6");
  deck(0.86, 0.5, 0.08, "#a8683a");
  const block = (size: [number, number, number], y: number, z: number, color: string) =>
    add(new T.BoxGeometry(...size), color).position.set(0, y, z);
  block([0.82, 0.5, 1.5], 0.8, -0.1, "#f3ead6");
  block([0.86, 0.2, 1.3], 0.8, -0.1, "#5b8fae");
  block([1.02, 0.1, 1.8], 1.1, -0.1, roof);
  block([0.4, 0.6, 0.35], 0.5, -2, "#46505c");
  return group;
}
