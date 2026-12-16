// Planar reflection for flat water (water kit). The cheapest mirror that still survives
// anything moving on or in the water (the raft, a swimmer later, lanterns doubled):
//   - rendered from the mirrored camera with an oblique near plane at the water level
//     (the three.js Reflector math), so nothing under the water leaks in;
//   - only the objects on REFLECT_LAYER (sky dome, backdrop strips, shore trees, raft,
//     lanterns), so the pass costs a handful of draws, not the whole scene;
//   - at a fraction of the canvas size (default 0.5), mipmapped, and sampled with a calm-
//     driven mip bias: glass gets a soft, slightly blurred copy (visual-language rule 8), the
//     rippled states a blurrier, distorted one;
//   - skipped entirely when the water body is off screen or the look is "sky only".
// One reflector per water LEVEL (the lake, the river reach and the fen sit at different
// levels in the world; a body only renders the one it is on).

import * as THREE from "three";

/** objects on this layer always appear in the water's reflection (sky, backdrop, raft, lanterns) */
export const REFLECT_LAYER = 1;
/** near detail (banks, trees, rocks): mirrored only on the 'full' tier. Use a low-LOD proxy
 * here where the main mesh is heavy (the bench mirrors a 96^2 terrain proxy, not the 320^2 one). */
export const REFLECT_DETAIL_LAYER = 2;

export class PlanarReflection {
  readonly target: THREE.WebGLRenderTarget;
  /** bias * reflProj * reflView: world point on the plane -> reflection texture coords */
  readonly textureMatrix = new THREE.Matrix4();
  readonly camera = new THREE.PerspectiveCamera();
  scale: number;
  level = 0;
  private readonly plane = new THREE.Plane();
  private readonly clip = new THREE.Vector4();
  private readonly q = new THREE.Vector4();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpT = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private readonly rot = new THREE.Matrix4();
  private readonly look = new THREE.Vector3();
  private readonly normal = new THREE.Vector3(0, 1, 0);
  private readonly planePoint = new THREE.Vector3();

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
    const n = this.normal;
    this.planePoint.set(0, this.level, 0);
    this.camPos.setFromMatrixPosition(camera.matrixWorld);
    if (this.camPos.y <= this.level) return false;

    const rc = this.camera;
    // mirrored eye
    this.tmpV.subVectors(this.planePoint, this.camPos).reflect(n).negate().add(this.planePoint);
    this.rot.extractRotation(camera.matrixWorld);
    this.look.set(0, 0, -1).applyMatrix4(this.rot).add(this.camPos);
    this.tmpT.subVectors(this.planePoint, this.look).reflect(n).negate().add(this.planePoint);
    rc.position.copy(this.tmpV);
    rc.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(n);
    rc.lookAt(this.tmpT);
    rc.far = camera.far;
    rc.near = camera.near;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(camera.projectionMatrix);

    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.textureMatrix.multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);

    // oblique near plane = the water plane (Lengyel), so nothing below the water is drawn
    this.plane
      .setFromNormalAndCoplanarPoint(n, this.planePoint)
      .applyMatrix4(rc.matrixWorldInverse);
    this.clip.set(
      this.plane.normal.x,
      this.plane.normal.y,
      this.plane.normal.z,
      this.plane.constant,
    );
    const pm = rc.projectionMatrix.elements;
    // The opposite clip corner is at z=0 for reversed depth, +1 otherwise.
    // Set the near boundary to w-z=0 or z+w=0 respectively. Mark the
    // camera before rendering so Three won't overwrite this oblique matrix.
    const reverse = camera.reversedDepth;
    if (rc.reversedDepth !== reverse) Object.assign(rc, { _reversedDepth: reverse });
    this.q
      .set(Math.sign(this.clip.x), Math.sign(this.clip.y), reverse ? 0 : 1, 1)
      .applyMatrix4(camera.projectionMatrixInverse);
    this.clip.multiplyScalar((reverse ? -1 : 2) / this.clip.dot(this.q));
    pm[2] = this.clip.x;
    pm[6] = this.clip.y;
    pm[10] = this.clip.z + (reverse ? -1 : 1);
    pm[14] = this.clip.w;
    rc.projectionMatrixInverse.copy(rc.projectionMatrix).invert();

    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, rc);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadow;
    return true;
  }

  dispose(): void {
    this.target.dispose();
  }
}
