import type { Vector3, Vector4 } from "three";

interface WakeInputs {
  splash: { value: Vector3 };
  uSrc: { value: readonly Vector4[] };
  uTrailN: { value: number };
  uTrailHull: { value: Vector4 };
}

/** Whether the shader would write zeros everywhere: no strength in any slot, path or splash. */
function silent({ splash, uSrc, uTrailN, uTrailHull }: WakeInputs) {
  return (
    splash.value.z <= 0 &&
    uSrc.value.every((s) => s.z <= 0) &&
    (uTrailN.value < 2 || uTrailHull.value.z <= 0)
  );
}

/** Skips the wake pass while nothing makes a wake and the map already holds zeros. */
export class WakeIdle {
  private zeroedBy: object | undefined;
  /** Call after a draw. `owner` holds the map: another one, or the same after a lost context,
   * starts with an undefined map. */
  drawn(inputs: WakeInputs, owner: object) {
    this.zeroedBy = silent(inputs) ? owner : undefined;
  }
  /** Call when the map loses its content, such as after a resize. */
  reset() {
    this.zeroedBy = undefined;
  }
  skips(inputs: WakeInputs, owner: object) {
    return this.zeroedBy === owner && silent(inputs);
  }
}
