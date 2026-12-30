import type { WaterEnv } from "../webgl2/waterMaterial.js";
import type { Disturber, InteractiveOptions, WaterPoint } from "./interactive.js";
import type { Preset, PresetInput, QualitySettings, Tier } from "./presets.js";
import type { QuerySurface } from "./querySurface.js";
import type { SetLevel } from "./shoreMaps.js";
import type { Source } from "./sources.js";

/** Common contract for hosts that switch rendering APIs. */
export interface WaterBackend extends QuerySurface {
  readonly look: Preset;
  readonly ready: Promise<void>;
  readonly level: number;
  readonly setLevel: SetLevel;
  readonly rebake: () => Promise<void>;
  enableInteractive(options: InteractiveOptions): boolean;
  disableInteractive(): void;
  addDisturber(body: Disturber): { remove(): boolean };
  removeDisturber(body: Disturber): boolean;
  splash(pos: WaterPoint, strength: number, radius: number): boolean;
  addWakeSource(source: Source): { remove(): void };
  setPreset(input: PresetInput, options?: { blend?: number }): void;
  setQuality(tier: Tier | Partial<QualitySettings>): Promise<void>;
  setLighting(env: WaterEnv, shoreWhite?: number): void;
  setEnvironment(env: Partial<WaterEnv> | "auto"): void;
  update(seconds: number): void;
  dispose(): void;
}
