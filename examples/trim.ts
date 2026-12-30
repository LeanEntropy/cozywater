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
}

const SETTLE = 3.2; // 1/s, the boat takes about a second to find its angle
const BRAKE = 0.35; // Slowing down acts less than pushing.
const DIP = -0.4; // The bow never aims lower than this (degrees).
const HARDEST = 4; // m/s^2, so a jump in speed cannot throw the boat about.

/** The stern of a motor boat squats and its bow rises as it gains speed. */
export class Trim {
  /** Bow up (radians). */
  angle = 0;
  private rate = 0;
  private last: number | undefined;
  private readonly options: Required<TrimOptions>;
  constructor(options: TrimOptions) {
    this.options = { cruise: 2.5, push: 0.9, fullSpeed: 5, ...options };
  }

  update(speed: number, dt: number) {
    if (!(dt > 0)) return;
    const { cruise, push, fullSpeed } = this.options;
    const gain = (speed - (this.last ?? speed)) / dt;
    this.last = speed;
    const part = Math.min(1, Math.max(0, speed / fullSpeed));
    const force = Math.max(-HARDEST, Math.min(HARDEST, gain)) * (gain < 0 ? BRAKE : 1);
    const degrees = cruise * part * part * (3 - 2 * part) + push * force;
    const target = (Math.max(DIP, degrees) * Math.PI) / 180;
    // A critically damped spring, solved exactly, so it moves the same at any frame rate.
    const off = this.angle - target;
    const slope = this.rate + SETTLE * off;
    const fade = Math.exp(-SETTLE * dt);
    this.angle = target + (off + slope * dt) * fade;
    this.rate = (this.rate - SETTLE * slope * dt) * fade;
  }

  /** Call after the hull has its pose on the waves. Its bow points along +Z, rotation order YXZ. */
  apply(hull: T.Object3D) {
    hull.rotation.x -= this.angle;
    // Turn about a point a third of the way from the stern, so the bow lifts and the stern sinks.
    hull.position.y += (this.options.halfLength / 3) * Math.sin(this.angle);
  }
}
