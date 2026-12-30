import * as THREE from "three";
import { FoamFleet, type Slot } from "./foamFleet.js";
import type { FoamTrail } from "./foamTrail.js";
import { WakeTrail } from "./wakeTrail.js";

export { MAX_TRAIL, TRAIL_LIFE_S } from "./pathRecorder.js";

export const MAX_FIELD_SOURCES = 8;

export interface WakeSource {
  x: number;
  z: number;
  /** 0..1 */
  strength: number;
  /** m/s */
  speed: number;
  /** Box orientation is independent of the direction of travel. */
  yaw?: number;
  waves?: readonly THREE.Vector4[];
  /** unit heading */
  dirX: number;
  dirZ: number;
  halfLength: number;
  halfWidth: number;
  /** stable id: needed for the fade in/out across frames (no id: no fade) */
  id?: string;
  /** the raft and the swimmer: always get one of the RESERVED_WAKE_SLOTS */
  reserved?: boolean;
  footprint?: "circle" | "box" | "texture";
  /** a fast boat's two ribbons of foam (core/foamTrail.ts) */
  foamTrail?: FoamTrail;
  /** Where the bow points, for the foam. Default: the direction of travel. */
  bowX?: number;
  bowZ?: number;
  /** It was moved to another place since the last step: its path starts again here. */
  jumped?: boolean;
}

/** slots kept for the raft and the swimmer, whatever else is on the water */
export const RESERVED_WAKE_SLOTS = 2;
/** an admitted source fades in, an evicted one fades out, over this time (no pop) */
export const WAKE_FADE_S = 0.25;

export interface WakeRank {
  /** the sources that get a slot, best first (reserved first) */
  kept: WakeSource[];
  /** in the field window but over the budget */
  dropped: number;
  /** outside the field window (they would draw nothing) or strength 0 */
  culled: number;
}

const wakeScore = (s: WakeSource, fx: number, fz: number): number =>
  s.strength / (1 + (Math.hypot(s.x - fx, s.z - fz) / 16) ** 2);

/** The budget rule: cull what cannot show in the window,
 * give the first RESERVED_WAKE_SLOTS reserved sources their slots, then fill the rest by
 * score = strength / (1 + (distance to the focus / 16 m)^2). Ties: id, then input order.
 * Deterministic and independent of the input order (for sources with ids). */
export function rankWakeSources(
  sources: readonly WakeSource[],
  focusX: number,
  focusZ: number,
  fieldSize: number,
  max = MAX_FIELD_SOURCES,
): WakeRank {
  const half = fieldSize / 2;
  let culled = 0;
  const cand: { s: WakeSource; score: number; i: number; res: number }[] = [];
  sources.forEach((s, i) => {
    // rings reach ~8 m past the hull, a moving body's trail ~12 m more per m/s (capped)
    const reach = Math.max(s.halfLength, s.halfWidth) + 8 + 12 * Math.min(Math.max(s.speed, 0), 2);
    if (
      s.strength <= 0 ||
      Math.abs(s.x - focusX) > half + reach ||
      Math.abs(s.z - focusZ) > half + reach
    ) {
      culled++;
      return;
    }
    cand.push({ s, score: wakeScore(s, focusX, focusZ), i, res: 1 });
  });
  const byScore = (
    a: { s: WakeSource; score: number; i: number },
    b: { s: WakeSource; score: number; i: number },
  ): number => b.score - a.score || (a.s.id ?? "").localeCompare(b.s.id ?? "") || a.i - b.i;
  const reserved = cand.filter((c) => c.s.reserved).sort(byScore);
  for (const c of reserved.slice(0, RESERVED_WAKE_SLOTS)) c.res = 0;
  cand.sort((a, b) => a.res - b.res || byScore(a, b));
  const kept = cand.slice(0, max).map((c) => c.s);
  return { kept, dropped: cand.length - kept.length, culled };
}

export class WakeState {
  /** centre x, centre z, size (m), on (1/0): the water's uWakeRect */
  readonly rect = new THREE.Vector4(0, 0, 64, 0);
  readonly splash = new THREE.Vector3();
  readonly pose = new THREE.Vector4();
  private readonly limit: number;
  private readonly trail = new WakeTrail();
  constructor(footprint: THREE.Texture, sizeM = 64, maxSources = MAX_FIELD_SOURCES) {
    if (!Number.isInteger(maxSources) || maxSources < 1 || maxSources > MAX_FIELD_SOURCES)
      throw Error("Expected 1 to 8 wake sources");
    this.limit = maxSources;
    this.rect.z = sizeM;
    const src: THREE.Vector4[] = [];
    const dir: THREE.Vector4[] = [];
    for (let i = 0; i < MAX_FIELD_SOURCES; i++) {
      src.push(new THREE.Vector4());
      dir.push(new THREE.Vector4(1, 0, 1, 1));
    }
    this.inputs = {
      footprint: { value: footprint },
      packets: { value: Array.from({ length: 2 * MAX_FIELD_SOURCES }, () => new THREE.Vector4()) },
      /** kind, axis x and z, and how much of the straight wave shows */
      shape: { value: Array.from({ length: MAX_FIELD_SOURCES }, () => new THREE.Vector4()) },
      splash: { value: this.splash },
      hullPose: { value: this.pose },
      uRect: { value: new THREE.Vector3(0, 0, sizeM) },
      uTime: { value: 0 },
      uCount: { value: 0 },
      uSrc: { value: src },
      uSrcDir: { value: dir },
      ...this.trail.inputs,
    };
  }
  readonly inputs;
  private readonly weights = new Map<string, number>();
  /** samples uploaded by the last setSources() (debug, tests, telemetry) */
  get trailCount(): number {
    return this.trail.inputs.uTrailN.value;
  }

  /** Carry the recorded path along with the water. */
  advect(x: number, z: number): void {
    this.trail.advect(x, z);
  }
  /** The same for a boat with a foam trail, unless advect() already carries its path. */
  drift(id: string, x: number, z: number): void {
    this.trail.drift(id, x, z);
  }
  /** Forget all paths (a teleport): the wakes start again from the hulls. */
  clearTrail(): void {
    this.trail.clear();
  }

  private fleet: FoamFleet | undefined;
  /** The foam trails, while a source has one. Always the same object, so the water keeps its
   * shader when a source is added or replaced. */
  get foam(): FoamFleet | undefined {
    return this.fleet?.size ? this.fleet : undefined;
  }
  /** A source without this call leaves no foam. */
  addFoam(id: string, reserved = false): void {
    this.fleet ??= new FoamFleet();
    this.fleet.add(id, reserved);
  }
  removeFoam(id: string): void {
    this.fleet?.remove(id);
  }

  packPlanes(): void {
    this.trail.packPlanes();
  }

  /** what the last setSources() put in the slots (debug, tests, telemetry) */
  drawn: { id: string | undefined; strength: number }[] = [];
  lastRank: WakeRank = { kept: [], dropped: 0, culled: 0 };

  /** Rank the sources (rankWakeSources) and upload them. `dt` (s) drives the fades; the
   * default Infinity applies the ranking at once. The focus defaults to the field centre of
   * the last render(). Slot order: kept sources already drawn (and reserved ones), then
   * evicted ones still fading out, then newcomers, which fade in once a slot is free. */
  setSources(
    sources: readonly WakeSource[],
    dt = Number.POSITIVE_INFINITY,
    focusX = this.rect.x,
    focusZ = this.rect.y,
  ): void {
    // Of the boats with a foam trail only the main one keeps a slot by itself.
    const main = this.fleet?.choose(sources);
    const list = sources.map((s) => (main && s.id === main ? { ...s, reserved: true } : s));
    const rank = rankWakeSources(list, focusX, focusZ, this.rect.z, this.limit);
    this.lastRank = rank;
    const step = Number.isFinite(dt) ? Math.max(0, dt) / WAKE_FADE_S : Number.POSITIVE_INFINITY;
    const keptIds = new Set<string>();
    for (const s of rank.kept) if (s.id) keptIds.add(s.id);
    const byId = new Map<string, WakeSource>();
    for (const s of list) if (s.id) byId.set(s.id, s);
    const slots: Slot[] = [];
    const fresh: WakeSource[] = [];
    for (const s of rank.kept) {
      if (!s.id) {
        slots.push({ s, w: 1 });
        continue;
      }
      const w0 = this.weights.get(s.id);
      if (w0 === undefined && !s.reserved && Number.isFinite(step)) {
        fresh.push(s);
        continue;
      }
      const w = Math.min(1, (w0 ?? 0) + step);
      this.weights.set(s.id, w);
      slots.push({ s, w });
    }
    for (const [id, w0] of this.weights) {
      if (keptIds.has(id)) continue;
      const s = byId.get(id);
      const w = w0 - step;
      if (!s || w <= 0 || slots.length >= this.limit) {
        this.weights.delete(id);
        continue;
      }
      this.weights.set(id, w);
      slots.push({ s, w });
    }
    for (const s of fresh) {
      if (slots.length >= this.limit) break;
      const w = Math.min(1, step);
      this.weights.set(s.id as string, w);
      slots.push({ s, w });
    }
    this.inputs.uCount.value = slots.length;
    const src = this.inputs.uSrc.value;
    const dir = this.inputs.uSrcDir.value;
    for (let i = 0; i < MAX_FIELD_SOURCES; i++) {
      const e = slots[i];
      if (!e) {
        src[i]?.set(0, 0, 0, 0);
        continue;
      }
      for (let j = 0; j < 2; j++) {
        const out = this.inputs.packets.value[2 * i + j],
          wave = e.s.waves?.[j];
        if (wave) out?.copy(wave);
        else out?.set(0, 0, 0, 0);
      }
      const shape = this.inputs.shape.value;
      const { yaw, footprint } = e.s;
      shape[i]?.set(
        footprint === "texture" ? 1 : footprint === "circle" ? -1 : 0,
        yaw === undefined ? e.s.dirX : Math.sin(yaw),
        yaw === undefined ? e.s.dirZ : Math.cos(yaw),
        1,
      );
      src[i]?.set(e.s.x, e.s.z, e.s.strength * e.w, e.s.speed);
      dir[i]?.set(e.s.dirX, e.s.dirZ, e.s.halfLength, e.s.halfWidth);
    }
    this.drawn = slots.map((e) => ({ id: e.s.id, strength: e.s.strength * e.w }));
    // A step without a time ends the fades of the slots, but not those of the fleet.
    const time = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const fade = time / WAKE_FADE_S;
    const { fleet, trail } = this;
    const owner = trail.step(slots, time, fade, fleet);
    // The wave along the path takes the place of the owner's straight one.
    this.inputs.shape.value[owner]?.setW(fleet?.main ? 1 - fleet.lead : 0);
    fleet?.lay(slots, trail.paths, fade, trail.clock, focusX, focusZ);
  }

  setFootprint(texture: THREE.Texture) {
    const u = this.inputs.footprint;
    if (u) u.value = texture;
  }
  dispose() {
    this.weights.clear();
    this.clearTrail();
  }
}
