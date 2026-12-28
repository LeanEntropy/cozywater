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
  private fallback = 0;
  constructor(water: Surface, options: FloatOptions & { points?: "quad" }) {
    this.surface = water;
    this.quad = new Quad((x, z) => {
      const y = water.heightAt(x, z);
      return Number.isFinite(y) ? y : this.fallback;
    }, options);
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
    const { x, z } = position;
    const centre = this.surface.heightAt(x, z);
    this.fallback = Number.isFinite(centre) ? centre : this.y;
    this.quad.update(x, z, yaw, 0, dt);
  }
}
