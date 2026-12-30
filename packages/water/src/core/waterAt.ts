// waterAt(x, z): the CPU twin of every water body. The same depth, flow and
// swell the shader draws, so a raft, a floating leaf or (later) a swimmer agree with the
// picture. One call for all bodies.
//
// Overlaps: every body has a unique `priority` and
// the wet body with the HIGHEST priority wins, whatever the array order (no first-wet rule).
// Default ranks: river/channel 40 > fen 30 > lake 20 > sea 10 (narrow and flowing beats broad
// and still, inland beats the sea), a body at a higher level placed above the ones it sits on.
// The bake uses the same resolveBody() (waterMap.ts bakeLevelMap), so the map the shader reads
// and this function agree on who owns every point. In production, depthAt/flowAt read the
// baked map through its CPU twin (waterMap.ts mapBackedBodies): CPU == shader to 8-bit
// precision, shown by tests/waterkit.spec.ts.
//
// Height = level + Gerstner swell x smoothstep(1.5, 8, depth) + wind waves + surf crests. The shader also fades each
// wave between 25 and 50 wavelengths from the camera; this twin is camera-independent, so it
// matches the picture within ~160 m of the camera (the shortest wave, 6.5 m x 25).

import { type Wave, windShelter, windWaveHeight } from "./params.js";
import { swellHeight } from "./swell.js";

export interface WaterBody {
  readonly id: string;
  /** surface level (m) */
  readonly level: number;
  /** unique; the wet body with the highest priority owns a point (see the header) */
  readonly priority: number;
  /** depth below the level at (x, z); <= 0 means outside / dry */
  depthAt(x: number, z: number): number;
  /** unit-scaled flow (the water map's GB), multiplied by the body's flow speed */
  flowAt(x: number, z: number): [number, number];
  /** current flow speed m/s and swell amplitude (from the body's live look) */
  flowSpeed(): number;
  swellAmp(): number;
  /** the body's own wave set (absent: the kit's SWELL) and the depths (m) between which
   * its swell fades in (absent: 1.5 .. 8). The shader reads the same numbers (uWaveA/B, uSwellFade). */
  swellWaves?(): readonly Wave[];
  swellFade?(): readonly [number, number];
  /** live wind waves: significant amplitude (m), wind direction and bank shelter (absent:
   * none). The shader reads the same numbers (uWindWaves). */
  windWaves?(): { readonly amp: number; readonly dirDeg: number; readonly shelter: number };
  /** height (m) of the travelling surf crests at a wet point of the given depth at time t
   * (absent: none). The base water of `Water` reads the shore map and the same function as
   * both shaders (core/surf.ts). */
  surfAt?(x: number, z: number, depth: number, t: number): number;
  /** height (m) that solid walls add by lapping, by sending wind waves and swell of the given amplitudes
   * back and by sheltering the water behind them (absent: none, core/walls.ts). */
  wallAt?(
    x: number,
    z: number,
    depth: number,
    windAmp: number,
    swellAmp: number,
    t: number,
  ): number;
}

export interface WaterSample {
  body: string | null;
  height: number;
  depth: number;
  flowX: number;
  flowZ: number;
}

/** Throws unless ids and priorities are unique and the priorities finite. Call once at load. */
export function validateBodies(bodies: readonly WaterBody[]): void {
  const ids = new Set<string>();
  const pr = new Map<number, string>();
  for (const b of bodies) {
    if (ids.has(b.id)) throw new Error(`waterAt: duplicate body id "${b.id}"`);
    ids.add(b.id);
    if (!Number.isFinite(b.priority))
      throw new Error(`waterAt: body "${b.id}" has a non-finite priority`);
    const other = pr.get(b.priority);
    if (other !== undefined)
      throw new Error(`waterAt: bodies "${other}" and "${b.id}" share priority ${b.priority}`);
    pr.set(b.priority, b.id);
  }
}

/** The body that owns (x, z): the wet one with the highest priority, or null on dry land. */
export function resolveBody(bodies: readonly WaterBody[], x: number, z: number): WaterBody | null {
  let best: WaterBody | null = null;
  let depth = 0;
  for (const b of bodies) {
    if (best && b.priority <= best.priority) continue;
    const d = b.depthAt(x, z);
    if (d > 0) {
      best = b;
      depth = d;
    }
  }
  resolvedDepth = depth;
  return best;
}
/** The depth that the last resolveBody() found, so nobody has to read the map again. A body may
 * resolve others while it answers, so take it before asking the body anything else. */
export let resolvedDepth = 0;

export const swellFade = (depth: number, lo = 1.5, hi = 8): number => {
  const t = Math.min(1, Math.max(0, (depth - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Height of the surface of `b` where it is `depth` deep. */
export function surfaceHeight(b: WaterBody, x: number, z: number, t: number, depth: number) {
  const wind = b.windWaves?.();
  const swell = b.swellAmp() * swellFade(depth, ...(b.swellFade?.() ?? [1.5, 8]));
  const windAmp = wind ? wind.amp * windShelter(depth, wind.shelter) : 0;
  return (
    b.level +
    swellHeight(x, z, t, swell, b.swellWaves?.()) +
    (wind ? windWaveHeight(x, z, t, windAmp, wind.dirDeg) : 0) +
    (b.surfAt?.(x, z, depth, t) ?? 0) +
    (b.wallAt?.(x, z, depth, windAmp, swell, t) ?? 0)
  );
}

export function waterAt(
  bodies: readonly WaterBody[],
  x: number,
  z: number,
  t: number,
): WaterSample {
  const b = resolveBody(bodies, x, z);
  if (!b) return { body: null, height: Number.NEGATIVE_INFINITY, depth: 0, flowX: 0, flowZ: 0 };
  const depth = resolvedDepth;
  const [fx, fz] = b.flowAt(x, z);
  const s = b.flowSpeed();
  return {
    body: b.id,
    height: surfaceHeight(b, x, z, t, depth),
    depth,
    flowX: fx * s,
    flowZ: fz * s,
  };
}
