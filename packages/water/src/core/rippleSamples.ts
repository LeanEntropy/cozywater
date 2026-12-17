import { DataUtils, MathUtils } from "three";

export const width = 16;
const maxAge = 6;

/** One transfer in flight. The completed grid stays in world space as the patch scrolls. */
export class RippleSamples {
  private readonly heights = new Float32Array(width * width);
  private frame = 0;
  private captured = -Infinity;
  private requested = 0;
  private busy = false;
  private disposed = false;
  private x = 0;
  private z = 0;
  private originX = 0;
  private originZ = 0;

  constructor(
    private readonly cell: number,
    private readonly resolution: number,
  ) {}

  tick(x: number, z: number) {
    this.frame++;
    this.x = x;
    this.z = z;
  }

  async request(read: (offset: number) => Promise<Uint16Array>) {
    if (this.disposed || this.busy || this.frame === this.requested) return;
    this.busy = true;
    const frame = this.frame,
      x = this.x,
      z = this.z;
    this.requested = frame;
    try {
      const rgba = await read((this.resolution - width) / 2);
      if (this.disposed || this.frame - frame >= maxAge) return;
      for (let i = 0; i < this.heights.length; i++) {
        const h = DataUtils.fromHalfFloat(rgba[i * 4] ?? 0);
        this.heights[i] = Number.isFinite(h) && Math.abs(h) <= 0.451 ? h : 0;
      }
      this.originX = x;
      this.originZ = z;
      this.captured = frame;
    } catch {
      // Device loss or unavailable readback must never interrupt simulation.
      this.captured = -Infinity;
    } finally {
      this.busy = false;
    }
  }

  height(x: number, z: number) {
    const age = this.frame - this.captured;
    if (age >= maxAge) return 0;
    const u = (x - this.originX) / this.cell,
      v = (z - this.originZ) / this.cell;
    const edge = (width - 1) / 2;
    const margin = edge - Math.max(Math.abs(u), Math.abs(v));
    if (!(margin > 0)) return 0;
    const radius = Math.hypot(x - this.x, z - this.z) / (this.cell * this.resolution);
    const weight =
      MathUtils.smoothstep(margin, 0, 2) *
      (1 - MathUtils.smoothstep(radius, 0.34, 0.49)) *
      (1 - MathUtils.smoothstep(age, 2, maxAge));
    const a = Math.floor(u + edge),
      b = Math.floor(v + edge);
    const row = (i: number) =>
      MathUtils.lerp(this.heights[i] ?? 0, this.heights[i + 1] ?? 0, u + edge - a);
    const i = b * width + a;
    return weight * MathUtils.lerp(row(i), row(i + width), v + edge - b);
  }

  dispose() {
    this.disposed = true;
    this.captured = -Infinity;
  }
}
