import { DataUtils } from "three";
import type { WakeState } from "../../src/core/wakeState.js";
import type { BoatPose } from "./paths.js";

export const RES = 2048;
export const WINDOW = 32;
/** Slope length or foam: a larger step between neighbouring 1/64 m texels is a tear. */
export const TEAR = 0.03;
export const HULL = { halfLength: 2.7, halfWidth: 0.9 };
const CENTRE_LINE = 0.1;
const OUTLINE = 0.3;
const FADE = Math.ceil(RES * 0.1);

const half = Float32Array.from({ length: 65536 }, (_, i) => DataUtils.fromHalfFloat(i));
export const decode = (bits: number | undefined) => half[bits ?? 0x7e00] ?? NaN;
// Math.hypot is an order of magnitude slower, and this runs for millions of texels.
const length = (x: number, z: number) => Math.sqrt(x * x + z * z);

export interface Tears {
  /** Neighbouring texel pairs over the limit, in slope or foam. */
  pairs: number;
  slopePairs: number;
  foamPairs: number;
  maxSlope: number;
  maxFoam: number;
  peakSlope: number;
  /** World position of the largest step. */
  worst: { x: number; z: number };
  finite: boolean;
}

/** World metres of a texel centre. Row 0 is the smallest z in both renderers. */
export const world = (index: number, centre: number) =>
  centre + ((index + 0.5) / RES - 0.5) * WINDOW;

/** Texels the seam count skips: the path's own centre line, where the churn flips sign even on
 * a straight wake, and the hull's contact outline. */
export function skipMask(state: WakeState, boat: BoatPose): Uint8Array {
  const mask = new Uint8Array(RES * RES);
  const { x: cx, y: cz } = state.rect;
  function paint(
    [x0, x1]: readonly [number, number],
    [z0, z1]: readonly [number, number],
    pad: number,
    distance: (x: number, z: number) => number,
  ) {
    const cell = (v: number, c: number) => ((v - c) / WINDOW + 0.5) * RES;
    const last = (v: number, c: number) => Math.min(RES - 1, Math.ceil(cell(v + pad, c)));
    const first = (v: number, c: number) => Math.max(0, Math.floor(cell(v - pad, c)));
    for (let j = first(z0, cz); j <= last(z1, cz); j++)
      for (let i = first(x0, cx); i <= last(x1, cx); i++)
        if (distance(world(i, cx), world(j, cz)) <= pad) mask[j * RES + i] = 1;
  }
  const trail = state.inputs.uTrail.value.slice(0, state.inputs.uTrailN.value);
  trail.forEach((b, i) => {
    const a = trail[i - 1];
    if (!a) return;
    const ex = b.x - a.x,
      ez = b.y - a.y,
      square = Math.max(ex * ex + ez * ez, 1e-9);
    paint(
      [Math.min(a.x, b.x), Math.max(a.x, b.x)],
      [Math.min(a.y, b.y), Math.max(a.y, b.y)],
      CENTRE_LINE,
      (x, z) => {
        const h = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.y) * ez) / square));
        return length(x - a.x - ex * h, z - a.y - ez * h);
      },
    );
  });
  const reach = HULL.halfLength + HULL.halfWidth;
  const ax = Math.sin(boat.yaw),
    az = Math.cos(boat.yaw);
  paint([boat.x - reach, boat.x + reach], [boat.z - reach, boat.z + reach], OUTLINE, (x, z) => {
    const dx = x - boat.x,
      dz = z - boat.z;
    const qx = Math.abs(dx * ax + dz * az) - HULL.halfLength,
      qz = Math.abs(dz * ax - dx * az) - HULL.halfWidth;
    return Math.abs(length(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0));
  });
  return mask;
}

function scan(mask: Uint8Array, visit: (texel: number) => void) {
  for (let j = FADE; j < RES - FADE; j++)
    for (let k = j * RES + FADE; k < (j + 1) * RES - FADE; k++) if (!mask[k]) visit(k);
}

/** Count neighbours, along both axes, that differ by more than TEAR. A smooth slope shrinks with
 * the texel spacing and a tear does not, so 1/64 m texels separate the two. */
export function countTears(
  data: Uint16Array,
  mask: Uint8Array,
  centre: { x: number; y: number },
  mark?: (texel: number) => void,
): Tears {
  // Infinity and NaN have every exponent bit set.
  let finite = true;
  for (let i = 0; i < data.length; i++) if (((data[i] ?? 0) & 0x7c00) === 0x7c00) finite = false;
  let slopePairs = 0,
    foamPairs = 0,
    pairs = 0,
    maxSlope = 0,
    maxFoam = 0,
    peakSlope = 0,
    worst = 0,
    at = 0;
  scan(mask, (k) => {
    const x = decode(data[4 * k]),
      z = decode(data[4 * k + 1]),
      foam = decode(data[4 * k + 2]);
    peakSlope = Math.max(peakSlope, length(x, z));
    for (const q of [k + 1, k + RES]) {
      if (mask[q]) continue;
      const slopeStep = length(x - decode(data[4 * q]), z - decode(data[4 * q + 1])),
        foamStep = Math.abs(foam - decode(data[4 * q + 2])),
        step = Math.max(slopeStep, foamStep);
      maxSlope = Math.max(maxSlope, slopeStep);
      maxFoam = Math.max(maxFoam, foamStep);
      if (step > worst) {
        worst = step;
        at = k;
      }
      if (slopeStep > TEAR) slopePairs++;
      if (foamStep > TEAR) foamPairs++;
      if (step > TEAR) {
        pairs++;
        mark?.(k);
      }
    }
  });
  return {
    pairs,
    slopePairs,
    foamPairs,
    maxSlope,
    maxFoam,
    peakSlope,
    worst: { x: world(at % RES, centre.x), z: world(Math.floor(at / RES), centre.y) },
    finite,
  };
}

/** Largest slope change of a counted texel between two frames of a still field. */
export function frameChange(a: Uint16Array, b: Uint16Array, mask: Uint8Array): number {
  let max = 0;
  scan(mask, (k) => {
    const dx = decode(a[4 * k]) - decode(b[4 * k]),
      dz = decode(a[4 * k + 1]) - decode(b[4 * k + 1]);
    max = Math.max(max, length(dx, dz));
  });
  return max;
}
