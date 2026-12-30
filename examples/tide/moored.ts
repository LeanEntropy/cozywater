import type { Water } from "cozywater";
import * as T from "three";
import { HULL } from "./dinghy";

/** How gradually the weight passes from the water to the sand (m). */
const SOFT = 0.03;
/** Seconds the hull takes to follow what carries it. */
const FOLLOW = 0.16;

/** A boat that rests on the water or the sand, whichever is higher under its bow, stern and sides.
 * The library's Floater knows no ground: over dry sand it keeps the last height of the water. */
export class Moored {
  y: number;
  pitch = 0;
  roll = 0;
  constructor(
    private readonly water: Pick<Water, "heightAt" | "level">,
    private readonly ground: (x: number, z: number) => number,
    readonly x: number,
    readonly z: number,
    readonly yaw: number,
  ) {
    this.y = this.support(0, 0);
    this.update(Number.POSITIVE_INFINITY);
  }
  /** Height that the water or the sand at one point gives the waterline of the hull. */
  private support(right: number, ahead: number) {
    const sn = Math.sin(this.yaw),
      c = Math.cos(this.yaw);
    const x = this.x + right * c + ahead * sn,
      z = this.z - right * sn + ahead * c;
    const sand = this.ground(x, z) + HULL.draft;
    const wave = this.water.heightAt(x, z);
    // Dry sand has no wave to read. The still water is below it there.
    const lift = (Number.isFinite(wave) ? wave : this.water.level) - sand;
    return sand + SOFT * Math.log1p(Math.exp(lift / SOFT));
  }
  update(dt: number) {
    const long = 0.8 * HULL.halfLength,
      wide = 0.4;
    const bow = this.support(0, long),
      stern = this.support(0, -long),
      right = this.support(wide, 0),
      left = this.support(-wide, 0);
    const k = 1 - Math.exp(-dt / FOLLOW);
    this.y += ((bow + stern + right + left) / 4 - this.y) * k;
    this.pitch += (Math.atan2(stern - bow, 2 * long) - this.pitch) * k;
    this.roll += (Math.atan2(right - left, 2 * wide) - this.roll) * k;
  }
  place(mesh: T.Object3D) {
    mesh.position.set(this.x, this.y, this.z);
    mesh.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
  }
}

/** A slack rope between two points, laid again as its ends move. */
export class Rope {
  readonly mesh: T.InstancedMesh;
  private readonly count = 16;
  constructor(private readonly length: number) {
    this.mesh = new T.InstancedMesh(
      new T.CylinderGeometry(0.018, 0.018, 1, 6),
      new T.MeshStandardMaterial({ color: "#d9c294", roughness: 0.9 }),
      this.count,
    );
    this.mesh.frustumCulled = false;
  }
  update(from: T.Vector3, to: T.Vector3) {
    // A parabola of about the right length hangs lower the closer its ends are.
    const span = from.distanceTo(to);
    const sag = Math.sqrt(Math.max(0, (3 / 8) * span * (this.length - span)));
    const at = (t: number) => {
      const p = from.clone().lerp(to, t);
      p.y -= 4 * sag * t * (1 - t);
      return p;
    };
    const up = new T.Vector3(0, 1, 0),
      matrix = new T.Matrix4(),
      turn = new T.Quaternion();
    for (let i = 0; i < this.count; i++) {
      const a = at(i / this.count),
        b = at((i + 1) / this.count);
      const along = b.clone().sub(a),
        size = along.length();
      turn.setFromUnitVectors(up, along.divideScalar(size));
      matrix.compose(a.add(b).multiplyScalar(0.5), turn, new T.Vector3(1, size * 1.05, 1));
      this.mesh.setMatrixAt(i, matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
