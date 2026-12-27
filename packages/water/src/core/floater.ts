export interface FloatOptions {
  radius: number;
  tilt: number;
  /** Fraction of the remaining distance covered, from 0 to 1. Applies per call,
   * or per 1/60 s when `update` receives `dt`. */
  ease: number;
}
export class Floater {
  private readonly heightAt: (x: number, z: number, t: number) => number;
  private readonly options: FloatOptions;
  constructor(heightAt: (x: number, z: number, t: number) => number, options: FloatOptions) {
    this.heightAt = heightAt;
    this.options = options;
  }
  y = 0;
  pitch = 0;
  roll = 0;
  update(x: number, z: number, yaw: number, t: number, dt?: number) {
    if (dt !== undefined && !(Number.isFinite(dt) && dt >= 0))
      throw Error("Expected non-negative seconds");
    if (dt === 0) return;
    const { radius: r, tilt, ease } = this.options;
    const k = dt === undefined ? ease : 1 - Math.max(0, 1 - ease) ** (dt * 60);
    const sn = Math.sin(yaw) * r,
      c = Math.cos(yaw) * r;
    const h = (dx: number, dz: number) => this.heightAt(x + dx, z + dz, t);
    const rear = h(sn, c),
      bow = h(-sn, -c),
      right = h(c, -sn),
      left = h(-c, sn);
    this.y += ((rear + bow + right + left) / 4 - this.y) * k;
    this.pitch += (Math.atan2(bow - rear, 2 * r) * tilt - this.pitch) * k;
    this.roll += (Math.atan2(right - left, 2 * r) * tilt - this.roll) * k;
  }
}
