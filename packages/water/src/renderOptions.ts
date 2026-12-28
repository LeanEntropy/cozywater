import type * as T from "three";
import type { decodeBake } from "./bake/index.js";
import type { WallSet } from "./core/outline.js";
import type { WaterQueries } from "./core/queries.js";
import type { MapRect } from "./core/waterMap.js";
import type { WakeSources } from "./webgl2/sources.js";
import type { createShore } from "./webgl2/swash.js";

export interface RenderOptions {
  walls?: WallSet;
  bounds: MapRect;
  shore: ReturnType<typeof createShore>;
  map: Promise<ReturnType<typeof decodeBake>>;
  queries?: WaterQueries;
  fogChunk?: string;
  reflection: {
    width: number;
    layers: number[];
    detailLayer?: number;
    onBegin?(): void;
    onEnd?(): void;
  };
  sources: WakeSources;
  depthFoam: () => boolean;
  controls: { wakeGain: T.IUniform<number>; showWake: T.IUniform<boolean> };
}

export interface SurfaceSettings {
  full: boolean;
  period: number;
  forcing?: { strength: number; frequency: number };
  reach: number;
  shelf: number;
  swell: number;
  /** Wind waves: significant amplitude (m), wind direction, bank shelter. Absent: none. */
  wind?: { amp: number; dirDeg: number; shelter: number };
  waves: number;
  depthTint: T.Color;
  absorption: number;
  /** Surf cycles from the host's simulation (absent: integrated here from the forcing). */
  cycles?: number;
}
