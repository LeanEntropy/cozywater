import type { Tier } from "./presets.js";
import { RippleSamples } from "./rippleSamples.js";

export interface WaterPoint {
  x: number;
  z: number;
}
export interface InteractiveOptions {
  /** World-space centre, sampled once per update. */
  follow: () => WaterPoint;
  /** Patch width in metres. Defaults to 30. */
  size?: number;
  /** Even grid width in texels. Overrides the tier default. */
  resolution?: number;
  /** Asynchronously include nearby ripple heights in CPU probes. Default false. */
  buoyancy?: boolean;
}
export interface Disturber {
  position: () => WaterPoint;
  radius: number;
  /** Displaced height in metres. Defaults to 0.08. */
  strength?: number;
}
export interface Obstacle extends WaterPoint {
  radius: number;
}

export const resolutions: Record<Tier, number> = { low: 0, medium: 192, high: 256, ultra: 256 };
export const capacity = 16;
export const step = 1 / 60;
export const maxSteps = 8;
const speed = 4;

function validPoint(p: WaterPoint) {
  if (
    !Number.isFinite(p.x) ||
    !Number.isFinite(p.z) ||
    Math.max(Math.abs(p.x), Math.abs(p.z)) > 1e7
  )
    throw Error("Invalid patch position");
  return { x: p.x, z: p.z };
}
function disc(radius: number, strength = 0) {
  if (
    !Number.isFinite(radius) ||
    radius <= 0 ||
    radius > 100 ||
    !Number.isFinite(strength) ||
    Math.abs(strength) > 1
  )
    throw Error("Invalid patch disc");
}

export function patchSettings(options: InteractiveOptions, tier: Tier) {
  const size = options.size ?? 30;
  const resolution = options.resolution ?? resolutions[tier];
  if (
    !Number.isFinite(size) ||
    size < 1 ||
    size > 1000 ||
    !Number.isInteger(resolution) ||
    resolution % 2 ||
    resolution > 512 ||
    (resolution < 16 && !(tier === "low" && options.resolution === undefined))
  )
    throw Error("Invalid patch grid");
  const cell = size / (resolution || 1);
  // Five-point stability with height diffusion D requires Courant^2 + 2D <= 0.5.
  const courant2 = Math.min(0.45, ((speed * step) / cell) ** 2);
  return { size, resolution, cell, courant2 };
}

export interface PatchStep {
  x: number;
  z: number;
  shiftX: number;
  shiftZ: number;
  sources: Float32Array;
  count: number;
  obstacles: Float32Array;
  solids: number;
}

/** Backend-independent fixed clock, integer scrolling and input sampling.
 * Buffers are borrowed for the duration of each synchronous dispatch. */
export class PatchInputs {
  readonly samples?: RippleSamples;
  private readonly bodies = new Map<Disturber, WaterPoint>();

  private readonly pulses: ObstacleWithStrength[] = [];
  // Keep the latest impacts for two weaker rebounds. Fresh inputs always
  // have priority over rebounds in the fixed-size GPU source buffer.
  private readonly rebounds: ObstacleWithStrength[] = [];
  private readonly sources = new Float32Array(capacity * 3 * 4);
  private readonly obstacles = new Float32Array(capacity * 4);
  private time = 0;
  private ix = 0;
  private iz = 0;
  private started = false;
  readonly grid: ReturnType<typeof patchSettings>;
  constructor(
    private readonly options: InteractiveOptions,
    tier: Tier,
    private readonly solids: Iterable<Obstacle> = [],
  ) {
    this.grid = patchSettings(options, tier);
    if (options.buoyancy && this.grid.resolution)
      this.samples = new RippleSamples(this.grid.cell, this.grid.resolution);
  }
  addDisturber(body: Disturber) {
    disc(body.radius, body.strength);
    if (this.bodies.size >= capacity || this.bodies.has(body))
      throw Error("Duplicate or excess disturber");
    this.bodies.set(body, validPoint(body.position()));
    return { remove: () => this.removeDisturber(body) };
  }
  removeDisturber(body: Disturber) {
    return this.bodies.delete(body);
  }
  splash(pos: WaterPoint, strength: number, radius: number) {
    disc(radius, strength);
    if (this.pulses.length >= capacity) return false;
    this.pulses.push({ ...validPoint(pos), strength, radius, age: 0 });
    return true;
  }
  advance(dt: number, dispatch: (s: PatchStep) => void) {
    if (!Number.isFinite(dt) || dt < 0) throw Error("Invalid patch timestep");
    this.time += Math.min(dt, step * maxSteps);
    const steps = Math.floor(this.time / step + 1e-9);
    if (!steps) return;
    const { cell, resolution } = this.grid;
    const focus = validPoint(this.options.follow());
    const ix = Math.round(focus.x / cell),
      iz = Math.round(focus.z / cell);
    let n = 0;
    for (const p of this.solids) {
      if (Math.hypot(p.x - ix * cell, p.z - iz * cell) > this.grid.size * 0.5 + p.radius) continue;
      this.obstacles.set([p.x, p.z, p.radius, 0], 4 * n++);
      if (n === capacity) break;
    }
    const tracks = Array.from(this.bodies, ([body, start]) => {
      const end = validPoint(body.position());
      disc(body.radius, body.strength);
      return { body, start, end, dx: (end.x - start.x) / steps, dz: (end.z - start.z) / steps };
    });
    for (let i = 0; i < steps; i++) {
      let count = 0;
      // A moving disc adds a leading pressure lobe and removes its trailing
      // one. Stationary bodies and teleports inject no energy.
      for (const { body, start, dx, dz } of tracks) {
        const dist = Math.hypot(dx, dz);
        if (dist < 1e-6 || dist > Math.max(1, body.radius)) continue;
        const radius = Math.max(cell * 1.5, body.radius);
        const gain = body.strength ?? 0.08;
        const x = start.x + dx * i,
          z = start.z + dz * i;
        this.sources.set([x + dx, z + dz, radius, gain, x, z, radius, -gain], 4 * count);
        count += 2;
      }
      for (const p of this.pulses) {
        this.sources.set([p.x, p.z, Math.max(cell * 1.5, p.radius), p.strength], 4 * count++);
      }
      // Two smaller returning crests after the initial trough. Advance
      // on solver ticks so the wave spacing survives irregular frame times.
      for (const p of this.rebounds) {
        p.age++;
        if (p.age !== 12 && p.age !== 24) continue;
        if (count < capacity * 3) {
          const gain = p.age === 12 ? 0.58 : 0.3;
          this.sources.set(
            [p.x, p.z, Math.max(cell * 1.5, p.radius), p.strength * gain],
            4 * count++,
          );
        }
      }
      while (this.rebounds[0]?.age === 24) this.rebounds.shift();
      for (const p of this.pulses) {
        if (this.rebounds.length === capacity) this.rebounds.shift();
        this.rebounds.push(p);
      }
      dispatch({
        x: ix * cell,
        z: iz * cell,
        shiftX: this.started
          ? Math.max(-resolution, Math.min(resolution, ix - this.ix))
          : resolution,
        shiftZ: this.started
          ? Math.max(-resolution, Math.min(resolution, iz - this.iz))
          : resolution,
        sources: this.sources,
        count,
        obstacles: this.obstacles,
        solids: n,
      });
      this.samples?.tick(ix * cell, iz * cell);
      this.pulses.length = 0;
      this.started = true;
      this.ix = ix;
      this.iz = iz;
      this.time -= step;
    }
    for (const { body, end } of tracks) this.bodies.set(body, end);
  }
}
interface ObstacleWithStrength extends Obstacle {
  age: number;
  strength: number;
}
