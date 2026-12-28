import { MathUtils } from "three";

// Water lapping at solid objects. Rings start at the sides at the pace of the waves that reach the shore and travel out,
// thinning and fading, while the water at the sides swings up and down.
//
// A ring starts with the shape of the outline and ends as a circle, as ripples from any object do:
// waves from its different parts blend further out. So the way out is the distance to the outline
// at the sides, and turns gradually into the size of an oval round the object. The ovals share
// their foci: a long one gets rounder as it grows, and they never cross.
//
// The ring count u = way out - cycles is a whole number on every crest. It bends a little
// along the outline, and timing and strength vary with it, so a ring keeps its own shape as it
// moves. The swing at the sides is a longer wave coming in, on the same clock at the wall: each
// one that arrives sends out a ring.
//
// This file, shaders/lapping.glsl.ts and tsl/lapping.ts are direct translations of each other.

/** How far rings travel, counted in rings: in the smallest waves, and what the largest add. */
export const LAP_RANGE = [1.6, 3] as const;
/** Default share of that range for boxes and outlines, whose rings are wider. A ring moves out by one
 * per cycle and fades with age, so the range is also its lifetime in cycles. */
export const LAP_LIFE = 0.35;
const LAP_FAR = LAP_RANGE[0] + LAP_RANGE[1];
/** Distance in spacings over which the outline gives way to the oval. */
export const LAP_ROUND = 3.3;
/** The oval counts for at least this share of the distance, or rings would turn back in a bay of the
 * outline. Any share above 0.41 keeps them moving out. */
export const LAP_BAY = 0.45;
/** Rings draw apart as they leave, since longer ripples run ahead: spacing grows by twice this
 * per spacing. */
export const LAP_STRETCH = 0.07;
/** How softly the rings of neighbours join, in rings. */
export const LAP_JOIN = 0.5;
/** The longest range in spacings. */
export const LAP_REACH = LAP_FAR / (1 - LAP_STRETCH * LAP_FAR);
/** Crest height for strength 1, and the swing at the sides relative to it. Spacing = 1. */
export const LAP_HEIGHT = [0.23, 1.2] as const;
/** The swing at the sides is a long wave coming in: decay per spacing, and its length in spacings. */
export const LAP_SWING = [0.55, 2.2] as const;
/** Narrowness of a crest, exp(peak * (cos - 1)), scaled to a height of 1 around a mean of 0. */
export const LAP_PEAK = 2;
/** Bends of the rings: x and z frequency (1/m), drift (1/s), phase, size (rings). */
export const LAP_BENDS = [
  [2.3, 1.1, 0.35, 0, 0.025],
  [-1.9, 3.1, -0.5, 1.7, 0.015],
] as const;
/** Uneven timing of the rings: size and length (rings) of two slow changes. */
export const LAP_CLOCK = [
  [0.07, 3],
  [0.045, 5],
] as const;
/** Strength along a ring: mean, change, x and z frequency (1/m), change per ring, phase. */
export const LAP_FORCE = [0.74, 0.26, 0.83, -1.12, 2.1, 0.9] as const;
/** Wave sizes (significant amplitude, m) at 63% of the way to the largest lapping: its height, and
 * its spacing and range. Those start slowly, so calm water keeps its ripples close. */
export const LAP_SEA = [0.06, 0.1] as const;
/** Spacing (m) in the smallest waves, the same at a post and at a rock. */
export const LAP_NARROW = 0.18;
/** Fastest change of spacing (1/s). It is slower than the rings, so they keep moving out while the
 * waves change. */
export const LAP_EASE = 0.035;
/** Wave sizes (m) between which the waves' own return joins, and the share of the lapping it
 * replaces. */
export const LAP_TURN = [0.04, 0.16, 0.25] as const;

/** Mean level of the crest shape and the scale that makes its top 1. */
export const LAP_RIDGE = (() => {
  let mean = 0;
  for (let i = 0; i < 64; i++) mean += Math.exp(LAP_PEAK * (Math.cos((i * Math.PI) / 32) - 1)) / 64;
  return { mean: mean / (1 - mean), scale: 1 / (1 - mean) };
})();

/** Distance (m) between rings: wide round a platform, tight round a post. */
export const lapSpacing = (radius: number) => MathUtils.clamp(0.42 * Math.sqrt(radius), 0.25, 1.5);

export interface LapSea {
  /** m between rings */
  spacing: number;
  /** of the lapping, 0 to about 1 */
  strength: number;
  /** how far the rings travel, in rings */
  range: number;
  /** strength of the waves' own return */
  back: number;
}
/** What waves of a size (significant amplitude, m) make at an object. No waves, no lapping. */
export function lapSea(
  radius: number,
  reflect: number,
  round: boolean,
  sea: number,
  life = 1,
): LapSea {
  const grow = 1 - Math.exp(-sea / LAP_SEA[0]);
  const wide = 1 - Math.exp(-((sea / LAP_SEA[1]) ** 2));
  const turn = round ? 0 : MathUtils.smoothstep(sea, LAP_TURN[0], LAP_TURN[1]);
  return {
    spacing: LAP_NARROW + (lapSpacing(radius) - LAP_NARROW) * wide,
    strength: reflect * grow * (1 - LAP_TURN[2] * turn),
    range: life * (LAP_RANGE[0] + LAP_RANGE[1] * wide),
    back: reflect * turn,
  };
}

/** The oval of the same spread as a solid outline: centre, half the way between its foci as a
 * vector, and half its length. */
export function lapOval(points: readonly (readonly [number, number])[]) {
  let area = 0;
  let mx = 0;
  let mz = 0;
  let xx = 0;
  let zz = 0;
  let xz = 0;
  const [ox, oz] = points[0] as readonly [number, number];
  points.forEach(([ax, az], i) => {
    const [bx, bz] = points[(i + 1) % points.length] as readonly [number, number];
    const [ux, uz, vx, vz] = [ax - ox, az - oz, bx - ox, bz - oz] as const;
    const twice = ux * vz - uz * vx;
    area += twice / 2;
    mx += (twice * (ux + vx)) / 6;
    mz += (twice * (uz + vz)) / 6;
    xx += (twice * (ux * ux + ux * vx + vx * vx)) / 12;
    zz += (twice * (uz * uz + uz * vz + vz * vz)) / 12;
    xz += (twice * (2 * ux * uz + ux * vz + vx * uz + 2 * vx * vz)) / 24;
  });
  mx /= area;
  mz /= area;
  xx = xx / area - mx * mx;
  zz = zz / area - mz * mz;
  xz = xz / area - mx * mz;
  // The spread along the long and short axes is a quarter of the half axes squared.
  const split = Math.hypot((xx - zz) / 2, xz);
  const focus = Math.sqrt(8 * split);
  const turn = Math.atan2(xz, (xx - zz) / 2) / 2;
  return {
    x: ox + mx,
    z: oz + mz,
    fx: focus * Math.cos(turn),
    fz: focus * Math.sin(turn),
    half: Math.sqrt(4 * ((xx + zz) / 2 + split)),
  };
}
export type LapOval = ReturnType<typeof lapOval>;

/** Size of the oval through a point, 0 for the one that fits the object. */
export const lapRound = ({ x, z, fx, fz, half }: LapOval, px: number, pz: number) =>
  (Math.hypot(px - x - fx, pz - z - fz) + Math.hypot(px - x + fx, pz - z + fz)) / 2 - half;

/** The way out in rings, `d` metres from the outline on the oval `round`. */
export function lapWay(d: number, round: number, spacing: number) {
  const oval = Math.max(round, LAP_BAY * d);
  const q = (d + (oval - d) * MathUtils.smoothstep(d / spacing, 0, LAP_ROUND)) / spacing;
  return q / (1 + LAP_STRETCH * Math.max(q, 0));
}

const clock = (u: number) =>
  LAP_CLOCK.reduce((v, [size, every]) => v + size * Math.sin((2 * Math.PI * u) / every), u);
const ridge = (u: number) =>
  LAP_RIDGE.scale * Math.exp(LAP_PEAK * (Math.cos(2 * Math.PI * u) - 1)) - LAP_RIDGE.mean;

/** Height (m) of the lapping at a way out of `s` rings, `cycles` rings after the start. */
export function lapHeight(
  x: number,
  z: number,
  t: number,
  cycles: number,
  s: number,
  { spacing, strength, range }: Omit<LapSea, "back">,
) {
  if (s >= range || strength <= 0) return 0;
  let bend = 0;
  for (const [fx, fz, drift, phase, size] of LAP_BENDS)
    bend += size * Math.sin(fx * x + fz * z + drift * t + phase);
  const beat = bend - cycles;
  const [mean, change, fx, fz, ring, phase] = LAP_FORCE;
  const force = mean + change * Math.sin(fx * x + fz * z + ring * (s + beat) + phase);
  const out = force * (1 - s / range) ** 2 * ridge(clock(s + beat));
  const swing = LAP_HEIGHT[1] * Math.exp(-LAP_SWING[0] * s) * ridge(clock(beat - s / LAP_SWING[1]));
  return LAP_HEIGHT[0] * spacing * strength * (out + swing * Math.min(1, range - s));
}
