import { type Travel, travelled } from "./foamTrail.js";
import type { WakeSource } from "./wakeState.js";

/** uploaded path points (the raft): newest first, the live position at 0. */
export const MAX_TRAIL = 48;
/** a trail sample older than this is dropped (s) */
export const TRAIL_LIFE_S = 9;

/** Points stored by distance alone, with the live one. They set the bow mask and the tail fade,
 * so this limit is separate from MAX_TRAIL. */
const MAX_ANCHORS = 20;
export const spacing = (speed: number) =>
  Math.max(1, Math.min(speed * TRAIL_LIFE_S, 54) / (MAX_ANCHORS - 3));
/** Turns store extra points: every 12 degrees, at least this far apart (m). */
const BEND_COS = Math.cos((12 * Math.PI) / 180);
const BEND_M = 0.35;
/** Slower than this (m/s) the hull keeps its last heading. */
const STEERAGE = 0.3;
/** A heading that swings by more than 120 degrees at once is a reversal. */
const REVERSAL_COS = -0.5;

export interface TrailPoint extends Travel {
  x: number;
  z: number;
  /** clock at the time */
  t: number;
  speed: number;
  /** unit direction of travel */
  dx: number;
  dz: number;
  /** stored by distance, not for a bend */
  anchor: boolean;
  /** A reversal stores its turning point twice, once per direction. No wake joins the two. */
  cusp?: boolean;
}

/** Where a hull has been, as few points as its wake and its foam need. */
export class PathRecorder {
  /** the points of the last step, newest first: the live position, then the stored ones */
  path: readonly TrailPoint[] = [];
  private trail: TrailPoint[] = [];
  /** the hull at the last step, with the heading it last had steerage on */
  private live: TrailPoint | undefined;
  private steered = false;

  advect(x: number, z: number): void {
    for (const p of this.live ? [this.live, ...this.trail] : this.trail) {
      p.x += x;
      p.z += z;
    }
  }
  clear(): void {
    this.trail = [];
    this.live = undefined;
    this.steered = false;
  }

  step(s: WakeSource, dt: number, clock: number): void {
    if (s.jumped) this.clear();
    const live = this.record(s, dt, clock);
    const path = [live];
    // (skip a stored sample the hull is still sitting on: a zero-length first segment)
    for (const p of this.trail)
      if (path.length > 1 || p.cusp || Math.hypot(p.x - s.x, p.z - s.z) >= 0.05) path.push(p);
    this.path = path;
  }

  /** Store the hull's position when it is due. Returns the live point. */
  private record(s: WakeSource, dt: number, clock: number): TrailPoint {
    const speed = Math.abs(s.speed);
    const anchor = this.trail.find((p) => p.anchor);
    const moved = anchor ? Math.hypot(s.x - anchor.x, s.z - anchor.z) : Number.POSITIVE_INFINITY;
    // a jump (teleport, bookmark): no streak across the lake
    if (anchor && moved > 12 + speed * 0.5) this.clear();
    const { trail, live: old, steered } = this;
    if (speed >= STEERAGE) this.steered = true;
    const { dx, dz } = old && speed < STEERAGE ? old : { dx: s.dirX, dz: s.dirZ };
    const at = { x: s.x, z: s.z, t: clock, speed, dx, dz };
    const live = { ...at, ...travelled(old, at, dt), anchor: false };
    this.live = live;
    if (old && steered && dx * old.dx + dz * old.dz < REVERSAL_COS) {
      // The wake fades out at the turning point, because the speed there is 0. A leg too short
      // to matter is dropped, so a jittering hull does not fill the trail.
      const cusp = { ...old, speed: 0, anchor: false, cusp: true };
      if (trail[0] && Math.hypot(old.x - trail[0].x, old.z - trail[0].z) < BEND_M) trail.shift();
      if (!trail[0]?.cusp) trail.unshift(cusp);
      trail.unshift({ ...cusp, dx, dz, pace: 0 });
      live.pace = 0;
      // Changing gear is not a bend.
      live.turned = old.turned;
    }
    const last = trail[0];
    const gap = last ? Math.hypot(s.x - last.x, s.z - last.z) : Number.POSITIVE_INFINITY;
    const due = moved >= spacing(speed);
    const bent = !!last && dx * last.dx + dz * last.dz <= BEND_COS;
    if (!last || (gap >= BEND_M && (due || bent))) trail.unshift({ ...live, anchor: !last || due });
    let anchors = trail.filter((p) => p.anchor).length;
    for (let p = trail.at(-1); p; p = trail.at(-1)) {
      const full = trail.length >= MAX_TRAIL || anchors >= MAX_ANCHORS;
      if (!full && clock - p.t <= TRAIL_LIFE_S) break;
      if (p.anchor) anchors--;
      trail.pop();
    }
    return live;
  }
}
