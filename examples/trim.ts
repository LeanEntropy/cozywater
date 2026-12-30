import type * as T from "three";

export interface TrimOptions {
  /** Half the hull's length (m). */
  halfLength: number;
  /** How far the bow rises at a steady full speed (degrees). */
  cruise?: number;
  /** How much more it rises while the engine pushes (degrees per m/s^2). */
  push?: number;
  /** Speed from which the boat rides at its cruising angle (m/s). */
  fullSpeed?: number;
  /** The most it leans towards the inside of a turn (degrees). */
  lean?: number;
}

const SETTLE = 3.2; // 1/s, the boat takes about a second to find its angles
const BRAKE = 0.35; // Slowing down acts less than pushing.
const DIP = -0.4; // The bow never aims lower than this (degrees).
const HARDEST = 4; // m/s^2, so a jump in speed cannot throw the boat about.

const TIGHT = 8; // m/s^2 sideways, a turn from which the lean grows little further
const DEGREE = Math.PI / 180;

/** A critically damped spring, solved exactly, so it moves the same at any frame rate. */
class Spring {
  value = 0;
  private rate = 0;
  follow(target: number, dt: number) {
    const off = this.value - target;
    const slope = this.rate + SETTLE * off;
    const fade = Math.exp(-SETTLE * dt);
    this.value = target + (off + slope * dt) * fade;
    this.rate = (this.rate - SETTLE * slope * dt) * fade;
  }
}

/**
 * The stern of a motor boat squats and its bow rises as it gains speed. In a turn the boat leans
 * towards the inside.
 */
export class Trim {
  private readonly pitch = new Spring();
  private readonly roll = new Spring();
  private last: number | undefined;
  private lastYaw: number | undefined;
  private readonly options: Required<TrimOptions>;
  constructor(options: TrimOptions) {
    this.options = { cruise: 2.5, push: 0.9, fullSpeed: 5, lean: 5.5, ...options };
  }

  /** Bow up (radians). */
  get angle() {
    return this.pitch.value;
  }
  /** Lean towards the hull's own +X side (radians). */
  get lean() {
    return this.roll.value;
  }

  /** `yaw` is the hull's rotation.y. Without it the boat does not lean. */
  update(speed: number, dt: number, yaw?: number) {
    if (!(dt > 0)) return;
    const { cruise, push, fullSpeed, lean } = this.options;
    const gain = (speed - (this.last ?? speed)) / dt;
    this.last = speed;
    const part = Math.min(1, Math.max(0, speed / fullSpeed));
    const force = Math.max(-HARDEST, Math.min(HARDEST, gain)) * (gain < 0 ? BRAKE : 1);
    const degrees = cruise * part * part * (3 - 2 * part) + push * force;
    this.pitch.follow(Math.max(DIP, degrees) * DEGREE, dt);

    // The shorter way round, so a full circle is no jump.
    const turned = yaw === undefined ? 0 : yaw - (this.lastYaw ?? yaw);
    this.lastYaw = yaw;
    const sideways = (speed * Math.atan2(Math.sin(turned), Math.cos(turned))) / dt;
    this.roll.follow(lean * Math.tanh(sideways / TIGHT) * DEGREE, dt);
  }

  /** Call after the hull has its pose on the waves. Its bow points along +Z, rotation order YXZ. */
  apply(hull: T.Object3D) {
    hull.rotation.x -= this.angle;
    hull.rotation.z -= this.lean;
    // Turn about a point a third of the way from the stern, so the bow lifts and the stern sinks.
    hull.position.y += (this.options.halfLength / 3) * Math.sin(this.angle);
  }
}
