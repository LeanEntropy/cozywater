import type { WaterEnv } from "../webgl2/waterMaterial.js";
import type { Preset, PresetInput, QualitySettings, Tier } from "./presets.js";
import type { QuerySurface } from "./querySurface.js";
import type { Source } from "./sources.js";

/** Common contract for hosts that switch rendering APIs. */
export interface WaterBackend extends QuerySurface {
  readonly look: Preset;
  readonly ready: Promise<void>;
  addWakeSource(source: Source): { remove(): void };
  setPreset(input: PresetInput, options?: { blend?: number }): void;
  setQuality(tier: Tier | Partial<QualitySettings>): Promise<void>;
  setLighting(env: WaterEnv, shoreWhite?: number): void;
  setEnvironment(env: Partial<WaterEnv> | "auto"): void;
  update(seconds: number): void;
  dispose(): void;
}
