// Planar reflection for flat water (water kit). The cheapest mirror that still survives
// anything moving on or in the water (the raft, a swimmer later, lanterns doubled):
//   - rendered from the mirrored camera with an oblique near plane at the water level
//     (the three.js Reflector math), so nothing under the water leaks in;
//   - only the objects on REFLECT_LAYER (sky dome, backdrop strips, shore trees, raft,
//     lanterns), so the pass costs a handful of draws, not the whole scene;
//   - at a fraction of the canvas size (default 0.5), mipmapped, and sampled with a calm-
//     driven mip bias: glass gets a soft, slightly blurred copy (visual-language rule 8), the
//     rippled states a blurrier, distorted one;
//   - skipped only when the camera is at or below the water level, never for being off screen.
// One reflector per water LEVEL (the lake, the river reach and the fen sit at different
// levels in the world; a body only renders the one it is on).

import * as THREE from "three";
import { MirrorCamera } from "../core/mirrorCamera.js";

/** objects on this layer always appear in the water's reflection (sky, backdrop, raft, lanterns) */
export const REFLECT_LAYER = 1;
/** near detail (banks, trees, rocks): mirrored only on the 'full' tier. Use a low-LOD proxy
 * here where the main mesh is heavy (the bench mirrors a 96^2 terrain proxy, not the 320^2 one). */
export const REFLECT_DETAIL_LAYER = 2;

export class PlanarReflection {
  readonly target: THREE.WebGLRenderTarget;
  private readonly view = new MirrorCamera();
  /** bias * reflProj * reflView: world point on the plane -> reflection texture coords */
  readonly textureMatrix = this.view.textureMatrix;
  readonly camera = this.view.camera;
  scale: number;
  level = 0;
  /** mips: blur by mip bias (calm-driven). Without mips the blur is the bilinear upsample of
   * the low-res target only (cheaper: no mip chain per frame; use scale ~0.33). */
  private readonly detailLayer: number;
  constructor(
    scale = 0.5,
    mips = true,
    layers: readonly number[] = [REFLECT_LAYER, REFLECT_DETAIL_LAYER],
    detailLayer = REFLECT_DETAIL_LAYER,
  ) {
    this.detailLayer = detailLayer;
    this.scale = scale;
    this.target = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType,
      generateMipmaps: mips,
      minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: 0,
    });
    this.target.texture.name = "water-reflection";
    this.camera.layers.disableAll();
    for (const layer of layers) this.camera.layers.enable(layer);
  }

  /** 'full': sky + backdrop + raft + near detail; 'far': sky + backdrop + raft only */
  set detail(on: boolean) {
    if (on) this.camera.layers.enable(this.detailLayer);
    else this.camera.layers.disable(this.detailLayer);
  }
  get detail(): boolean {
    return this.camera.layers.isEnabled(this.detailLayer);
  }

  setSize(w: number, h: number): void {
    const tw = Math.max(16, Math.round(w * this.scale));
    const th = Math.max(16, Math.round(h * this.scale));
    if (this.target.width !== tw || this.target.height !== th) this.target.setSize(tw, th);
  }

  /** Render the mirror for `camera`. Returns false if the camera is below the plane. */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
  ): boolean {
    if (!this.view.prepare(camera, this.level, THREE.WebGLCoordinateSystem)) return false;
    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadow;
    return true;
  }

  dispose(): void {
    this.target.dispose();
  }
}
