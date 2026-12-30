import * as THREE from "three";
import { type Travel, travelled } from "./foamTrail.js";
import type { WakeSource } from "./wakeState.js";

/** uploaded path points (the raft): newest first, the live position at 0. */
export const MAX_TRAIL = 48;
/** a trail sample older than this is dropped (s) */
export const TRAIL_LIFE_S = 9;

/** Points stored by distance alone, with the live one. They set the bow mask and the tail fade,
 * so this limit is separate from MAX_TRAIL. */
const MAX_ANCHORS = 20;
const spacing = (speed: number) =>
  Math.max(1, Math.min(speed * TRAIL_LIFE_S, 54) / (MAX_ANCHORS - 3));
/** Turns store extra points: every 12 degrees, at least this far apart (m). */
const BEND_COS = Math.cos((12 * Math.PI) / 180);
const BEND_M = 0.35;
/** A turn is felt this far before and after it (m). */
const EASE_M = 6;
/** Slower than this (m/s) the hull keeps its last heading. */
const STEERAGE = 0.3;
/** A heading that swings by more than 120 degrees at once is a reversal. */
const REVERSAL_COS = -0.5;
/** More than 45 degrees between a point's heading and its segment is an abrupt corner. */
const CORNER_COS = Math.SQRT1_2;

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

/** The trail owner's path (the first reserved source with an id: the raft). The live
 * position is prepended to the stored samples on upload. */
export class WakeTrail {
  readonly inputs = {
    uTrail: { value: Array.from({ length: MAX_TRAIL }, () => new THREE.Vector4()) },
    uTrailAxis: { value: Array.from({ length: MAX_TRAIL }, () => new THREE.Vector4()) },
    /** The dividing planes in blocks of four, for the shader's search: x, z and offset. */
    uPlanes: { value: Array.from({ length: (MAX_TRAIL / 4) * 3 }, () => new THREE.Vector4()) },
    uBounds: { value: new THREE.Vector4() },
    uTrailN: { value: 0 },
    uTrailHull: { value: new THREE.Vector4(3, 3, 0, 0) },
  };
  private trail: TrailPoint[] = [];
  /** the hull at the last step, with the heading it last had steerage on */
  private live: TrailPoint | undefined;
  private steered = false;
  private trailId: string | null = null;
  /** seconds counted by step() */
  clock = 0;
  /** the points of the last step, newest first */
  path: readonly TrailPoint[] = [];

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

  step(slots: readonly { s: WakeSource; w: number }[], dt: number): void {
    this.clock += dt;
    let slot = slots.findIndex((e) => e.s.foamTrail && e.s.id);
    if (slot < 0) slot = slots.findIndex((e) => e.s.reserved && e.s.id);
    const own = slots[slot];
    if (!own) {
      this.clear();
      this.trailId = null;
      this.path = [];
      this.inputs.uTrailN.value = 0;
      return;
    }
    const s = own.s;
    if (this.trailId !== s.id || s.jumped) {
      this.clear();
      this.trailId = s.id as string;
    }
    const live = this.record(s, dt);
    const path = [live];
    // (skip a stored sample the hull is still sitting on: a zero-length first segment)
    for (const p of this.trail)
      if (path.length > 1 || p.cusp || Math.hypot(p.x - s.x, p.z - s.z) >= 0.05) path.push(p);
    this.path = path;
    this.upload(path, s);
    this.inputs.uTrailHull.value.set(s.halfLength, s.halfWidth, s.strength * own.w, slot);
  }

  /** Store the hull's position when it is due. Returns the live point. */
  private record(s: WakeSource, dt: number): TrailPoint {
    const speed = Math.abs(s.speed);
    const anchor = this.trail.find((p) => p.anchor);
    const moved = anchor ? Math.hypot(s.x - anchor.x, s.z - anchor.z) : Number.POSITIVE_INFINITY;
    // a jump (teleport, bookmark): no streak across the lake
    if (anchor && moved > 12 + speed * 0.5) this.clear();
    const { trail, live: old, steered } = this;
    if (speed >= STEERAGE) this.steered = true;
    const { dx, dz } = old && speed < STEERAGE ? old : { dx: s.dirX, dz: s.dirZ };
    const at = { x: s.x, z: s.z, t: this.clock, speed, dx, dz };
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
      if (!full && this.clock - p.t <= TRAIL_LIFE_S) break;
      if (p.anchor) anchors--;
      trail.pop();
    }
    return live;
  }

  private upload(path: readonly TrailPoint[], s: WakeSource) {
    const { uTrail, uTrailN, uBounds } = this.inputs;
    let minX = s.x,
      maxX = s.x,
      minZ = s.z,
      maxZ = s.z,
      fastest = 0,
      oldest = 0;
    spread(path).forEach((p, i) => {
      oldest = this.clock - p.t;
      uTrail.value[i]?.set(p.x, p.z, oldest, p.speed);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
      fastest = Math.max(fastest, p.speed);
    });
    // Conservative envelope for the entire polyline, including turns.
    // Allow four Gaussian widths beyond both the bow packet and stern wash.
    const bow = 0.9 * s.halfWidth + 0.33 * (Math.max(0.4, fastest) * oldest + s.halfLength);
    const sigma = 0.55 + 0.1 * (oldest + s.halfLength / 0.4);
    const wash = 0.8 * s.halfWidth + 0.22 * oldest;
    const pad = Math.max(bow + 4 * sigma, 4 * wash);
    uBounds.value.set(minX - pad, minZ - pad, maxX + pad, maxZ + pad);
    uTrailN.value = path.length;
    layAxes(path, this.inputs.uTrailAxis.value, spacing(fastest));
  }

  /** Pack the planes for the shader. Call it before each draw, so they always match the points. */
  packPlanes(): void {
    const { uPlanes, uTrail, uTrailAxis, uTrailN } = this.inputs;
    for (let i = 0; i < MAX_TRAIL; i++) {
      const p = uTrail.value[i],
        axis = uTrailAxis.value[i];
      const block = 3 * Math.floor(i / 4);
      // Unused planes have every texel on the near side, so none lies between two of them.
      const used = p && axis && i < uTrailN.value;
      const plane = used ? [axis.x, axis.y, -(p.x * axis.x + p.y * axis.y)] : [0, 0, 1];
      plane.forEach((v, k) => {
        uPlanes.value[block + k]?.setComponent(i % 4, v);
      });
    }
  }
}

/** Bends take their time and speed from the anchors around them, by distance. Without this an
 * abrupt stop in a turn squeezes the whole change of speed into the last short stretch. */
function spread(path: readonly TrailPoint[]): TrailPoint[] {
  const out = [...path];
  let from = 0;
  path.forEach((b, i) => {
    const a = path[from];
    if (!a || !i || !(b.anchor || b.cusp)) return;
    const run = [0];
    for (let j = from + 1; j <= i; j++) {
      const p = path[j] ?? b,
        q = path[j - 1] ?? a;
      run.push((run.at(-1) ?? 0) + Math.hypot(p.x - q.x, p.z - q.z));
    }
    for (let j = from + 1; j < i; j++) {
      const h = (run[j - from] ?? 0) / (run.at(-1) || 1),
        p = path[j] ?? b;
      out[j] = { ...p, t: a.t + (b.t - a.t) * h, speed: a.speed + (b.speed - a.speed) * h };
    }
    from = i;
  });
  return out;
}

/** Per point: xy points back along the path, square to the point's dividing plane, with length
 * 1 + sample index (for the bow mask and the tail fade). zw is the curvature felt there, the
 * strongest turn to either side. */
function layAxes(path: readonly TrailPoint[], axes: readonly THREE.Vector4[], gap: number) {
  const segments = path.map((p, i) => {
    const next = path[i + 1];
    if (!next) return { x: 0, z: 0, length: 0 };
    const x = next.x - p.x,
      z = next.z - p.z,
      length = Math.hypot(x, z);
    return { x: x / (length || 1), z: z / (length || 1), length, cusp: p.cusp && next.cusp };
  });
  const joined = (i: number) => {
    const e = segments[i];
    return e?.length && !e.cusp ? e : undefined;
  };
  const back = path.map((p, i) => {
    const x = -p.dx,
      z = -p.dz;
    const a = joined(i - 1),
      b = joined(i);
    const corner = [a, b].some((e) => e && x * e.x + z * e.z < CORNER_COS);
    if (!corner) return { x, z };
    const mx = (a?.x ?? 0) + (b?.x ?? 0),
      mz = (a?.z ?? 0) + (b?.z ?? 0),
      length = Math.hypot(mx, mz);
    return length > 1e-4 ? { x: mx / length, z: mz / length } : { x: -(a?.z ?? 0), z: a?.x ?? 1 };
  });
  const turns = path.map((_, i) => {
    const a = back[i],
      b = back[i + 1],
      e = joined(i);
    if (!a || !b || !e) return 0;
    // The planes of a and b cross where side * curvature reaches 1.
    const reach = e.length * Math.min(e.x * a.x + e.z * a.z, e.x * b.x + e.z * b.z);
    return (a.x * b.z - a.z * b.x) / Math.max(reach, 1e-3);
  });
  // Whole numbers at the anchors, by distance between them and past the last one.
  const index = [0];
  let from = 0,
    count = 0;
  for (let i = 1; i < path.length; i++) {
    const anchor = path[i]?.anchor;
    if (!anchor && i < path.length - 1) continue;
    const run = segments.slice(from, i).reduce((sum, e) => sum + e.length, 0);
    const unit = anchor ? run : Math.max(run, gap);
    let walked = 0;
    for (; from < i; from++) {
      walked += segments[from]?.length ?? 0;
      index.push(count + walked / (unit || 1));
    }
    count++;
  }
  back.forEach(({ x, z }, i) => {
    // Ease a turn in and out along the path. A sudden one would leave a hard edge.
    let left = 0,
      right = 0;
    for (const step of [-1, 1]) {
      let away = 0;
      for (let j = step < 0 ? i - 1 : i; away < EASE_M; j += step) {
        const e = joined(j);
        if (!e) break;
        const turn = (turns[j] ?? 0) * (1 - away / EASE_M);
        left = Math.max(left, turn);
        right = Math.min(right, turn);
        away += e.length;
      }
    }
    const scale = 1 + (index[i] ?? 0);
    axes[i]?.set(x * scale, z * scale, left, right);
  });
}
