export { shoreAt, shoreDistance, shoreField, shoreWave } from "../core/shoreDistance.js";
export { waterAt } from "../core/waterAt.js";
export { bakeWaterMap, WaterMapCPU } from "../core/waterMap.js";
export { bakeWaterMaps, decodeBake, fetchBake, gzipBake, workerBake } from "./maps.js";
export {
  type BakeOptions,
  type DistanceJob,
  distanceJob,
  loadWaterMaps,
  type ShoreSource,
} from "./sources.js";
