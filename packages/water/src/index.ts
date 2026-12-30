export type { ShoreSource } from "./bake/index.js";
export { Floater } from "./buoyancy.js";
export { Floater as QuadFloater, type FloatOptions } from "./core/floater.js";
export type { FoamTrailOptions } from "./core/foamTrail.js";
export type { AddObstacle, WallObstacle } from "./core/outline.js";
export {
  DEFAULT_LOOK,
  deriveCalm,
  LOOK_COL_KEYS,
  LOOK_NUM_KEYS,
  N_SWELL,
  SWELL,
  type WaterLook,
  type Wave,
  WIND_WAVES,
  type WindWave,
  windShelter,
  windWaveHeight,
} from "./core/params.js";
export * from "./core/presets.js";
export type { LevelOptions, SetLevel } from "./core/shoreMaps.js";
export { swellHeight } from "./core/swell.js";
export type { WaterBody, WaterSample } from "./core/waterAt.js";
export type { MapRect } from "./core/waterMap.js";
export { WakeSources, WaterQueries, WaterRenderer } from "./renderer.js";
export type { RenderOptions } from "./renderOptions.js";
export * from "./water.js";
export type { Pose } from "./webgl2/sources.js";
export { createShore } from "./webgl2/swash.js";
export type { WaterEnv } from "./webgl2/waterMaterial.js";
