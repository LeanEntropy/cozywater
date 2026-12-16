import * as THREE from "three";

/** Reflect the world-space eye and clip everything below a horizontal surface. */
export class MirrorCamera {
  readonly camera = new THREE.PerspectiveCamera();
  readonly textureMatrix = new THREE.Matrix4();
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

  prepare(camera: THREE.PerspectiveCamera, level: number, system: THREE.CoordinateSystem) {
    const n = this.normal;
    this.planePoint.set(0, level, 0);
    this.camPos.setFromMatrixPosition(camera.matrixWorld);
    if (this.camPos.y <= level) return false;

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
    // WebGPU clips against z=0 instead of z=-w. The far corner is
    // unchanged, including before the host camera's first WebGPU render.
    const zeroToOne = system === THREE.WebGPUCoordinateSystem;
    rc.coordinateSystem = system;
    const pm = rc.projectionMatrix.elements;
    // The opposite clip corner is at z=0 for reversed depth, +1 otherwise.
    // Set the near boundary to w-z=0 or z+w=0 respectively. Mark the
    // camera before rendering so Three won't overwrite this oblique matrix.
    const reverse = camera.reversedDepth;
    if (rc.reversedDepth !== reverse) Object.assign(rc, { _reversedDepth: reverse });
    this.q
      .set(Math.sign(this.clip.x), Math.sign(this.clip.y), reverse ? 0 : 1, 1)
      .applyMatrix4(camera.projectionMatrixInverse);
    this.clip.multiplyScalar((reverse ? -1 : zeroToOne ? 1 : 2) / this.clip.dot(this.q));
    pm[2] = this.clip.x;
    pm[6] = this.clip.y;
    pm[10] = this.clip.z + (reverse ? -1 : zeroToOne ? 0 : 1);
    pm[14] = this.clip.w;
    rc.projectionMatrixInverse.copy(rc.projectionMatrix).invert();

    return true;
  }
}
