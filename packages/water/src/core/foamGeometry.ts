import * as T from "three";
import type { FoamFleet } from "./foamFleet.js";
import { FOAM_CORNERS, FOAM_ROWS, type FoamRibbons } from "./foamTrail.js";

/** Where a path crosses itself or that of another boat the stronger foam wins, so nothing doubles. */
export const foamBlending = {
  side: T.DoubleSide,
  depthTest: false,
  depthWrite: false,
  blending: T.CustomBlending,
  blendEquation: T.MaxEquation,
  blendSrc: T.OneFactor,
  blendDst: T.OneFactor,
} as const;

/** Sharp near the camera and calm far away. */
export const foamSampling = {
  depthBuffer: false,
  generateMipmaps: true,
  minFilter: T.LinearMipmapLinearFilter,
  anisotropy: 8,
} as const;

/** The ribbons of one boat as triangles. All boats share the index. */
class FoamGeometry extends T.BufferGeometry {
  constructor(
    readonly ribbons: FoamRibbons,
    index: T.BufferAttribute,
  ) {
    super();
    const { place, look } = ribbons;
    for (const [name, data] of Object.entries({ place, look }))
      this.setAttribute(name, new T.BufferAttribute(data, 4).setUsage(T.DynamicDrawUsage));
    this.setIndex(index);
  }
  /** Take over the rows of the last step. Returns false when there is nothing to draw. */
  refresh() {
    const { rows, share } = this.ribbons;
    if (rows < 2 || !share) return false;
    this.setDrawRange(0, (rows - 1) * FOAM_CORNERS * 3);
    for (const name of ["place", "look"]) {
      const attribute = this.getAttribute(name) as T.BufferAttribute;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, rows * FOAM_CORNERS * 4);
      attribute.needsUpdate = true;
    }
    return true;
  }
}

function triangles() {
  const index: number[] = [];
  for (let row = 0; row < FOAM_ROWS - 1; row++)
    for (let c = 0; c < FOAM_CORNERS; c += 2) {
      const a = row * FOAM_CORNERS + c,
        b = a + FOAM_CORNERS;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  return new T.Uint16BufferAttribute(index, 1);
}

/** All trails, a mesh each, that both renderers draw from above, and the window of the map. */
export class FoamSheet extends T.Scene {
  /** centre x, centre z, size (m), on */
  readonly window = new T.Vector4(0, 0, 1, 0);
  private readonly trails: readonly T.Mesh<FoamGeometry>[];
  constructor(
    readonly fleet: FoamFleet,
    material?: T.Material,
  ) {
    super();
    const index = triangles();
    this.trails = fleet.ribbons.map((r) => new T.Mesh(new FoamGeometry(r, index), material));
    for (const mesh of this.trails) mesh.frustumCulled = false;
    this.add(...this.trails);
  }
  /** Take over the trails of the last step. Returns false when there is nothing to draw. */
  refresh() {
    const { frame, texels } = this.fleet;
    const [x, z, size] = frame;
    if (!size) {
      this.window.w = 0;
      return false;
    }
    const texel = size / texels;
    this.window.set(Math.round(x / texel) * texel, Math.round(z / texel) * texel, size, 1);
    for (const mesh of this.trails) mesh.visible = mesh.geometry.refresh();
    return true;
  }
  dispose() {
    for (const mesh of this.trails) mesh.geometry.dispose();
  }
}
