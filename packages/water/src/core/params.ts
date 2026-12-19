// The water-kit parameter model: ONE set of knobs drives every water body (lake, river, fen,
// sea, tunnel). A body is a WaterLook (art values) plus a few per-body facts (level, map).
//
// calm (0..1) is the shared wind dial, written as calm so 1 = glass:
//   1.00  glass        pure mirror: no ripples, no swell, no glitter; sky + backdrop mirrored
//   ~0.85 cat's paws   glass with drifting rippled patches
//   ~0.55 gentle       rippled everywhere, broken sun/moon glitter path (today's "flatcalm")
//   ~0.25 breeze       stronger ripples, wider glitter, more distortion
//   0.00  choppy-ish   maximum chop (no whitecaps by design)
// Every derived number below is a smooth function of calm, so calm can be animated freely.

import * as THREE from "three";

export interface WaterLook {
  /** 0 = choppy-ish .. 1 = glass. The one shared dial. */
  calm: number;
  /** scattered colour of deep water (sRGB hex); the colour you see where the bed is gone */
  deep: string;
  /** scattered colour of shallow water (sRGB hex); the tint over the visible bed */
  shallow: string;
  /** absorption, 1/m: how fast the bed disappears. ~0.35 clear lake, 1.4 tannin fen */
  absorb: number;
  /** flow speed scale, m/s (multiplies the body's flow map or flowDir) */
  flowSpeed: number;
  /** flow direction in degrees when the body has no flow map (0 = +x, 90 = +z) */
  flowDirDeg: number;
  /** wind direction in degrees (ripple drift, cat's-paw drift) */
  windDirDeg: number;
  /** ripple size multiplier (1 = ~3.5 m tile) */
  rippleScale: number;
  /** reflection strength multiplier (1 = physical fresnel; >1 = more mirror, art) */
  reflection: number;
  /** extra base reflectance at glass (0..1): glass calm reads as a mirror even near the camera */
  mirrorBoost: number;
  /** sun/moon glitter multiplier */
  glitter: number;
  /** swell amplitude multiplier (sea only; 0 for lake/river/fen) */
  swell: number;
  /** rain-ring amount 0..1 */
  rain: number;
  /** night wake glow (sea-glow) 0..1 */
  wakeGlow: number;
  /** sRGB hex of the wake glow */
  glowColor: string;
  /** 0..1: how much sheltered shallows (near the bank) stay glassy while the open water ripples */
  shelter: number;
  /** sun scatter through the wave faces (the teal glow toward the sun), 0 = off */
  scatter: number;
  /** soft, broken foam where the water laps the shore, 0 = none */
  shoreFoam: number;
  /** foam of the wake field (stern wash, bow arms, round rocks), 0 = none */
  wakeFoam: number;
  /** depth (m) at which the swell reaches full height (it starts at 0.19 x this) */
  swellDepth: number;
  /** minimum ripple amplitude whatever the calm (so "calm" water still moves), 0..1 */
  chop: number;
  /** height multiplier of the short wind waves that displace the surface (1 = what the wind
   * and fetch raise, 0 = a flat sheet with shaded ripples only) */
  windWaves: number;
}

export const DEFAULT_LOOK: WaterLook = {
  calm: 0.55,
  deep: "#1f4f5e",
  shallow: "#5fa8a0",
  absorb: 0.45,
  flowSpeed: 0,
  flowDirDeg: -90,
  windDirDeg: 30,
  rippleScale: 1,
  reflection: 1,
  mirrorBoost: 0.35,
  glitter: 1,
  swell: 0,
  rain: 0,
  wakeGlow: 0,
  glowColor: "#4fd8c8",
  shelter: 0.6,
  scatter: 0.6,
  shoreFoam: 0.5,
  wakeFoam: 0.8,
  swellDepth: 8,
  chop: 0,
  windWaves: 1,
};

/** numeric keys of WaterLook (blendable) */
export const LOOK_NUM_KEYS = [
  "calm",
  "absorb",
  "flowSpeed",
  "flowDirDeg",
  "windDirDeg",
  "rippleScale",
  "reflection",
  "mirrorBoost",
  "glitter",
  "swell",
  "rain",
  "wakeGlow",
  "shelter",
  "scatter",
  "shoreFoam",
  "wakeFoam",
  "swellDepth",
  "chop",
  "windWaves",
] as const;
export const LOOK_COL_KEYS = ["deep", "shallow", "glowColor"] as const;

const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Everything the shader needs that depends on calm, in one place (shader and docs agree). */
export interface CalmDerived {
  /** ripple normal amplitude */
  ripple: number;
  /** cat's-paw gate threshold on a 0..1 noise: >1 no patches, <0 everywhere */
  paws: number;
  /** reflection blur, in mip levels of the half-res reflection */
  blur: number;
  /** screen-space reflection distortion */
  distort: number;
  /** glitter (specular sparkle) amount */
  glitter: number;
  /** glitter spread: lower shininess = wider path */
  shininess: number;
  /** swell (Gerstner) amplitude scale */
  swell: number;
  /** how much of mirrorBoost applies */
  glass: number;
}

export function deriveCalm(calm: number): CalmDerived {
  const c = Math.min(1, Math.max(0, calm));
  const w = 1 - c; // wind
  return {
    // zero at glass, a soft ramp through cat's paws, full at breeze
    // inside a cat's paw the ripple is already clearly visible at w ~0.15
    ripple: 0.7 * sstep(0.0, 0.25, w) + 0.3 * sstep(0.25, 1.0, w),
    // coverage of the patch noise: none at calm >= 0.98, patchy around 0.85, everywhere by 0.7
    paws: 1.0 - 1.4 * sstep(0.0, 0.35, w),
    blur: 1.0 + 1.8 * sstep(0.0, 0.6, w),
    distort: 0.25 + 0.95 * sstep(0.0, 1.0, w),
    glitter: sstep(0.02, 0.35, w),
    shininess: 900 - 760 * sstep(0.0, 1.0, w),
    swell: sstep(0.05, 1.0, w),
    glass: 1 - sstep(0.0, 0.45, w),
  };
}

// ---------------------------------------------------------------------------------------
// Ripple motion (shading only, no CPU height): each ripple layer travels at the phase speed of
// the wavelength that dominates its slopes, and re-forms every few wave periods instead of
// sliding as one rigid texture. Wind only sets the ripples' direction and amplitude (deriveCalm):
// a given wavelength runs at the same speed in any wind, and no wind leaves no ripple to move.

/** ripple tile sizes per metre of `3.5 * rippleScale`: the large layer, the fine one */
export const RIPPLE_TILES = [2.4, 0.7] as const;
/** the fixed fine-glitter detail tile (m) */
export const RIPPLE_DETAIL_TILE = 1.7;
/** The ripple texture's slopes peak at ~1/24 of a tile (textures.ts: the folded middle octave). */
const RIPPLE_SLOPE_WAVES = 24;
/** surface tension over density (m^3/s^2), clean water */
const CAPILLARY = 7.4e-5;
/** a ripple layer re-forms after this many of its wave periods (short waves decorrelate fast) */
const RIPPLE_COHERENCE = 5;

/** Phase speed (m/s) of a deep-water gravity-capillary wave of wavelength `lambda` (m). */
export function ripplePhaseSpeed(lambda: number): number {
  const k = (2 * Math.PI) / lambda;
  return Math.sqrt(9.81 / k + CAPILLARY * k);
}

export interface RippleMotion {
  /** phase speed (m/s): large layer, fine layer, fine-glitter detail */
  speed: [number, number, number];
  /** re-form period (s): large layer, fine layer */
  period: [number, number];
}

/** How the ripple layers move for a ripple tile of `3.5 * rippleScale` m (both renderers). */
export function rippleMotion(rippleScale: number): RippleMotion {
  const tile = 3.5 * Math.max(rippleScale, 1e-3);
  const lambda = [...RIPPLE_TILES.map((s) => s * tile), RIPPLE_DETAIL_TILE].map(
    (s) => s / RIPPLE_SLOPE_WAVES,
  );
  const c = lambda.map(ripplePhaseSpeed);
  const period = (i: number) => (RIPPLE_COHERENCE * (lambda[i] ?? 1)) / (c[i] ?? 1);
  return {
    speed: [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0],
    period: [period(0), period(1)],
  };
}

// ---------------------------------------------------------------------------------------
// Swell: a small Gerstner set, identical on CPU (waterAt) and GPU (vertex shader).
// Only the sea uses it (look.swell > 0); amplitudes are small: the cozy sea never gets steep.

export interface Wave {
  dirDeg: number;
  length: number;
  amp: number;
  phase: number;
}

export const SWELL: Wave[] = [
  { dirDeg: 80, length: 34, amp: 0.22, phase: 0.0 },
  { dirDeg: 60, length: 19, amp: 0.12, phase: 1.7 },
  { dirDeg: 115, length: 11, amp: 0.07, phase: 4.1 },
  { dirDeg: 95, length: 6.5, amp: 0.035, phase: 2.3 },
];
export const N_SWELL = SWELL.length;
const G = 9.81;

/** a body's own wave set, padded / cut to N_SWELL (a padded wave
 * has amplitude 0). The kit default is SWELL (the sea). */
export function padWaves(waves: readonly Wave[]): Wave[] {
  const out = waves.slice(0, N_SWELL).map((w) => ({ ...w }));
  while (out.length < N_SWELL) out.push({ dirDeg: 0, length: 10, amp: 0, phase: 0 });
  return out;
}

/** steepness of one wave of a set (0 for a padded, zero-amplitude wave) */
const waveQ = (k: number, amp: number): number => (amp > 1e-6 ? 0.6 / (k * amp * N_SWELL) : 0);

export function swellUniforms(waves: readonly Wave[] = SWELL): {
  a: THREE.Vector4[];
  b: THREE.Vector4[];
} {
  const a: THREE.Vector4[] = [];
  const b: THREE.Vector4[] = [];
  for (const w of padWaves(waves)) {
    const k = (2 * Math.PI) / w.length;
    const r = THREE.MathUtils.degToRad(w.dirDeg);
    a.push(new THREE.Vector4(Math.cos(r), Math.sin(r), k, w.amp));
    b.push(new THREE.Vector4(Math.sqrt(G * k), w.phase, waveQ(k, w.amp), 0));
  }
  return { a, b };
}

/** Gerstner height at a world (x, z) for a given amplitude scale (four fixed-point steps for
 * the horizontal displacement; measured against the shader: <= 0.5 cm, test/parity). */
export function swellHeight(
  x: number,
  z: number,
  t: number,
  ampScale: number,
  waves: readonly Wave[] = SWELL,
  orbit?: THREE.Vector2,
): number {
  if (ampScale <= 0) return 0;
  const SWELL = waves;
  let px = x;
  let pz = z;
  for (let it = 0; it < 4; it++) {
    let dx = 0;
    let dz = 0;
    for (const w of SWELL) {
      const k = (2 * Math.PI) / w.length;
      const r = THREE.MathUtils.degToRad(w.dirDeg);
      const cx = Math.cos(r);
      const cz = Math.sin(r);
      const A = w.amp * ampScale;
      const Q = waveQ(k, w.amp);
      const th = k * (cx * px + cz * pz) - Math.sqrt(G * k) * t + w.phase;
      dx += Q * A * cx * Math.cos(th);
      dz += Q * A * cz * Math.cos(th);
    }
    px = x - dx;
    pz = z - dz;
  }
  let y = 0;
  for (const w of SWELL) {
    const k = (2 * Math.PI) / w.length;
    const r = THREE.MathUtils.degToRad(w.dirDeg);
    const th = k * (Math.cos(r) * px + Math.sin(r) * pz) - Math.sqrt(G * k) * t + w.phase;
    if (orbit) {
      const speed = waveQ(k, w.amp) * w.amp * ampScale * Math.sqrt(G * k) * Math.sin(th);
      orbit.x += speed * Math.cos(r);
      orbit.y += speed * Math.sin(r);
    }
    y += w.amp * ampScale * Math.sin(th);
  }
  return y;
}

// ---------------------------------------------------------------------------------------
// Wind waves: the short chop a local wind raises, as real geometry. A fixed fan of sines
// around the wind direction with deep-water speeds, identical on CPU (waterAt) and GPU (the
// vertex shader of both renderers), so a hull sits in the waves the picture shows. Heights
// only: a few centimetres of chop needs no horizontal displacement.

export interface WindWave {
  /** heading off the wind direction, degrees */
  offDeg: number;
  /** wavelength, m */
  length: number;
  /** relative amplitude (the set is normalised, see windWaveTable) */
  amp: number;
  phase: number;
}

// The two longest waves carry a small hull (heave, pitch and roll); the short ones move the
// waterline along it. The headings cross widely so the crests break into cells, not stripes.
export const WIND_WAVES: readonly WindWave[] = [
  { offDeg: 14, length: 6.2, amp: 1, phase: 0.4 },
  { offDeg: -37, length: 4.1, amp: 0.9, phase: 2.9 },
  { offDeg: 55, length: 2.7, amp: 0.55, phase: 5.1 },
  { offDeg: -16, length: 1.8, amp: 0.36, phase: 1.3 },
  { offDeg: 72, length: 1.2, amp: 0.25, phase: 3.7 },
  { offDeg: -61, length: 0.8, amp: 0.18, phase: 0.2 },
];

/** Per-wave constants shared by the CPU twin and both shaders. Amplitudes are scaled so an
 * amplitude argument of 1 m gives a significant amplitude (half the significant wave height)
 * of 1 m: sqrt(2 * sum(amp^2)) = 1. The highest crests reach about 1.7 times that. */
export const windWaveTable = (() => {
  const norm = Math.sqrt(2 * WIND_WAVES.reduce((sum, w) => sum + w.amp * w.amp, 0));
  return WIND_WAVES.map((w) => {
    const k = (2 * Math.PI) / w.length;
    const r = THREE.MathUtils.degToRad(w.offDeg);
    return {
      k,
      omega: Math.sqrt(G * k),
      cos: Math.cos(r),
      sin: Math.sin(r),
      amp: w.amp / norm,
      phase: w.phase,
      length: w.length,
    };
  });
})();

/** A wave fades between these fractions of its length as the sample spacing (grid step or
 * pixel footprint, m) grows: full with five samples per wave, gone below two and a half. */
export const WIND_WAVE_FADE = [0.2, 0.4] as const;

/** How much of the wind waves survives over a shoaling bed: none at the waterline, and
 * `shelter` keeps the shallows under a bank calmer. Waves run in where the wind cannot reach,
 * so they lose half of what the shaded ripples lose there. */
export function windShelter(depth: number, shelter: number): number {
  const lee = 0.5 * shelter;
  return sstep(0.05, 0.5, depth) * (1 - lee + lee * sstep(0.2, 3, depth));
}

/** Height of the wind waves at a world (x, z): the CPU twin of the shader's windWaves().
 * `amp` is the significant amplitude in metres, `dirDeg` the wind direction. */
export function windWaveHeight(x: number, z: number, t: number, amp: number, dirDeg: number) {
  if (!(amp > 0)) return 0;
  const r = THREE.MathUtils.degToRad(dirDeg);
  const wx = Math.cos(r);
  const wz = Math.sin(r);
  let y = 0;
  for (const w of windWaveTable) {
    const dx = w.cos * wx - w.sin * wz;
    const dz = w.sin * wx + w.cos * wz;
    y += w.amp * Math.sin(w.k * (dx * x + dz * z) - w.omega * t + w.phase);
  }
  return y * amp;
}
