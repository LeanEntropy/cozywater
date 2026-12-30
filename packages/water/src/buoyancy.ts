import { type FloatOptions, Floater as Quad } from "./core/floater.js";

interface Surface {
  heightAt(x: number, z: number): number;
}
interface Point {
  x: number;
  z: number;
}

/** Four probes in local space. Dry samples use the centre or the last
 * floating height, so a beached object never accumulates infinite tilt. */
export class Floater {
  private readonly quad: Quad;
  private readonly surface: Surface;
  private x = 0;
  private z = 0;
  /** Height for the dry points of this update, asked for only when there is one. */
  private fallback: number | undefined;
  constructor(water: Surface, options: FloatOptions & { points?: "quad" }) {
    this.surface = water;
    this.quad = new Quad((x, z) => {
      const y = water.heightAt(x, z);
      if (Number.isFinite(y)) return y;
      this.fallback ??= this.centre();
      return this.fallback;
    }, options);
  }
  private centre() {
    const y = this.surface.heightAt(this.x, this.z);
    return Number.isFinite(y) ? y : this.y;
  }
  get y() {
    return this.quad.y;
  }
  get pitch() {
    return this.quad.pitch;
  }
  get roll() {
    return this.quad.roll;
  }
  update(position: Point, yaw: number, dt?: number) {
    this.x = position.x;
    this.z = position.z;
    this.fallback = undefined;
    this.quad.update(this.x, this.z, yaw, 0, dt);
  }
}
