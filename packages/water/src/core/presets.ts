import { Color, MathUtils } from "three";
import { DEFAULT_LOOK, LOOK_COL_KEYS, LOOK_NUM_KEYS, type WaterLook } from "./params.js";

export type Tier = "low" | "medium" | "high" | "ultra";
export interface QualitySettings {
  scale: number;
  mirror: number;
  wake: number;
  full: boolean;
  density: 1 | 2;
  contactFoam: boolean;
  detail: boolean;
  /** Segments around the surface grid. The spacing near the camera is 38.4 / grid metres,
   * which sets the shortest wind wave the mesh can carry. */
  grid: number;
  /** Texels across the carried foam map, or 0 to draw the wash without one. */
  foamMap: number;
}
export const tiers: Record<Tier, QualitySettings> = {
  low: {
    scale: 0.62,
    mirror: 384,
    wake: 128,
    full: false,
    density: 1,
    contactFoam: false,
    detail: false,
    grid: 128,
    foamMap: 0,
  },
  medium: {
    scale: 0.94,
    mirror: 640,
    wake: 256,
    full: true,
    density: 1,
    contactFoam: false,
    detail: false,
    grid: 192,
    foamMap: 256,
  },
  high: {
    scale: 1.25,
    mirror: 1280,
    wake: 384,
    full: true,
    density: 2,
    contactFoam: true,
    detail: false,
    grid: 256,
    foamMap: 384,
  },
  ultra: {
    scale: 1.25,
    mirror: 1280,
    wake: 384,
    full: true,
    density: 2,
    contactFoam: true,
    detail: true,
    grid: 288,
    foamMap: 384,
  },
};
export function quality(input: Tier | Partial<QualitySettings> = "medium", base = tiers.medium) {
  const q = typeof input === "string" ? { ...tiers[input] } : { ...base, ...input };
  if (
    ![q.mirror, q.wake, q.grid].every((v) => Number.isSafeInteger(v) && v > 0) ||
    q.grid < 16 ||
    q.grid > 1024 ||
    !(q.scale > 0) ||
    !Number.isSafeInteger(q.foamMap) ||
    (q.foamMap !== 0 && (q.foamMap < 64 || q.foamMap > 1024 || q.foamMap % 2 !== 0)) ||
    ![1, 2].includes(q.density)
  )
    throw Error("Invalid water quality");
  return q;
}
export type PresetId = "pond" | "lake" | "river" | "sea";
const defaults = {
  /** Normalized open-water exposure, from enclosed to unobstructed. */
  fetch: 0.6,
  /** Background swell arriving from outside the local wind field, 0..1. */
  distantSwell: 0,
  period: 3.4,
  reach: 8,
  amplitude: 0.35,
  run: 0.9,
  shelf: 2.5,
  rings: 0.6,
  streaks: 1,
  incidence: 1,
  setPeriod: 29,
  variation: 1,
  crowding: 0.625,
  erosion: 1,
};
export type ShoreLook = typeof defaults;
export type Preset = WaterLook & { shore: ShoreLook; calmRange: number; calmPeriod: number };
export type PresetInput =
  | PresetId
  | (Partial<WaterLook> & {
      /** Wind strength 0..1. Sets calm to 1 - wind before applying the calm cycle. */
      wind?: number;
      shore?: Partial<ShoreLook>;
      calmRange?: number;
      calmPeriod?: number;
    });
function preset(look: Partial<WaterLook>, shore: Partial<ShoreLook>): Preset {
  return {
    ...DEFAULT_LOOK,
    ...look,
    calmRange: 0,
    calmPeriod: 70,
    shore: { ...defaults, ...shore },
  };
}
export const presets: Record<PresetId, Preset> = {
  pond: preset(
    { calm: 0.95, shoreFoam: 0.18 },
    {
      fetch: 0.08,
      period: 4.5,
      reach: 3,
      amplitude: 0.15,
      run: 0.25,
      shelf: 1,
      rings: 0.22,
      streaks: 0.3,
    },
  ),
  lake: { ...preset({ calm: 0.82, shoreFoam: 0.78 }, {}), calmRange: 0.065 },
  river: preset(
    { calm: 0.55, flowSpeed: 1, shoreFoam: 0.8 },
    { fetch: 0.14, period: 3, reach: 3, amplitude: 0.18, run: 0.4, shelf: 1.5, streaks: 2 },
  ),
  sea: preset(
    { calm: 0.35, swell: 1, shoreFoam: 1, deep: "#123857" },
    {
      fetch: 1,
      distantSwell: 0.12,
      period: 2.6,
      reach: 14,
      amplitude: 0.6,
      run: 1.6,
      shelf: 4,
      rings: 1,
    },
  ),
};
export function resolvePreset(input: PresetInput = "lake", base = presets.lake): Preset {
  const p = typeof input === "string" ? presets[input] : input;
  if (!p) throw Error("Unknown water preset");
  const shore = { ...base.shore, ...p.shore };
  if (
    !(shore.period > 0 && shore.setPeriod > 0 && shore.reach > 0 && shore.erosion > 0) ||
    !Object.values(shore).every(Number.isFinite)
  )
    throw Error("Invalid shore settings");
  const { wind, ...rest }: Exclude<PresetInput, string> = p;
  const result = { ...base, ...rest, shore };
  if (![shore.fetch, shore.distantSwell, wind ?? 0].every((v) => v >= 0 && v <= 1))
    throw Error("Invalid wind or fetch");
  if (wind !== undefined) result.calm = 1 - wind;
  if (!(result.calmPeriod > 0) || !Number.isFinite(result.calmRange))
    throw Error("Invalid calm cycle");
  return result;
}
export function blendPreset(a: Preset, b: Preset, t: number): Preset {
  const k = MathUtils.clamp(t, 0, 1);
  const p = resolvePreset(a);
  for (const key of [...LOOK_NUM_KEYS, "calmPeriod", "calmRange"] as const) {
    const delta = b[key] - a[key];
    p[key] =
      a[key] +
      (key.endsWith("DirDeg") ? MathUtils.euclideanModulo(delta + 180, 360) - 180 : delta) * k;
  }
  for (const key of LOOK_COL_KEYS)
    p[key] = `#${new Color(a[key]).lerp(new Color(b[key]), k).getHexString()}`;
  for (const key of Object.keys(defaults) as (keyof ShoreLook)[])
    p.shore[key] = MathUtils.lerp(a.shore[key], b.shore[key], k);
  return p;
}

export function calmAt(look: Preset, time: number) {
  const phase = (2 * Math.PI * time) / look.calmPeriod;
  return MathUtils.clamp(look.calm + look.calmRange * Math.sin(phase), 0, 1);
}

/** Common forcing for buoyancy, shore crests and terrain film. */
export function waveForcing(wind: number, fetch: number, distantSwell = 0) {
  const local = MathUtils.clamp(wind, 0, 1) * fetch;
  const energy = local + (1 - local) * distantSwell;
  const strength = Math.min(1, energy * 1.45);
  return {
    strength,
    frequency: 0.35 + 0.65 * Math.sqrt(strength),
    swell: energy * energy * (3 - 2 * energy),
  };
}
export function presetWaves(p: Preset, time: number) {
  return waveForcing(1 - calmAt(p, time), p.shore.fetch, p.shore.distantSwell);
}

/** Significant amplitude in metres (half the significant wave height) of the short waves a
 * local wind raises: linear in wind, growing slowly with fetch. No wind, no waves. */
export function windWaveAmplitude(wind: number, fetch: number) {
  return 0.2 * MathUtils.clamp(wind, 0, 1) * MathUtils.clamp(fetch, 0, 1) ** 0.25;
}
/** The preset's wind waves at a time: amplitude (m), wind direction and bank shelter. Height
 * queries and both renderers read these three numbers. */
export function presetWindWaves(p: Preset, time: number) {
  return {
    amp: windWaveAmplitude(1 - calmAt(p, time), p.shore.fetch) * Math.max(0, p.windWaves),
    dirDeg: p.windDirDeg,
    shelter: MathUtils.clamp(p.shelter, 0, 1),
  };
}
