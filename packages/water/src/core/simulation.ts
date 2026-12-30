import * as T from "three";
import DistanceWorker from "../bake/distance.worker?worker&inline";
import { type BakeOptions, loadWaterMaps } from "../bake/index.js";
import type { WaterEnv } from "../webgl2/waterMaterial.js";
import type { MovingLevel } from "./movingLevel.js";
import { WallSet } from "./outline.js";
import { SWELL, windShelter } from "./params.js";
import {
  blendPreset,
  type Preset,
  type PresetInput,
  presetWaves,
  presetWindWaves,
  type QualitySettings,
  quality,
  resolvePreset,
  type Tier,
} from "./presets.js";
import { WaterQueries } from "./queries.js";
import { SURF_BREAK, SURF_HEIGHT, type SurfShape, surfWave } from "./surf.js";
import { type Wall, wallHeight } from "./walls.js";
import { swellFade, type WaterBody } from "./waterAt.js";
import type { MapRect } from "./waterMap.js";
export interface ShoreOptions extends Omit<BakeOptions, "level" | "density"> {
  waveBands?: false | { period?: number; reach?: number; crowding?: number; amplitude?: number };
  incidence?: number;
  setPeriod?: number;
  variation?: number;
  swash?: false | { height?: number; lace?: boolean };
  /** Rings from 0 to 1 control the incoming arc. Values up to 2 also wrap foam around obstacles as wind and swell increase. */
  foam?:
    | false
    | {
        waterline?: number;
        rings?: number;
        streaks?: number;
        erosion?: number;
        /** Breaking waves leave foam that the water carries up the sand and back. Default true.
         * Needs a tier with a foam map (Medium and up) and enough wind or swell to break. */
        carry?: boolean;
      };
  ramp?: { sheet?: string; shallow?: string; deep?: string; shelf?: number };
}
export interface HostOptions {
  scene: T.Scene;
  camera: T.PerspectiveCamera;
  bounds: MapRect | { size: number };
  level?: number;
  quality?: Tier | Partial<QualitySettings>;
  preset?: PresetInput;
  shore?: ShoreOptions;
  reflection?:
    | false
    | { layers?: number[]; detailLayer?: number; scale?: number; onBegin?(): void; onEnd?(): void };
  wake?: false | { window?: number; maxSources?: number };
  environment?: Partial<WaterEnv> | "auto";
}

function configure(input: PresetInput, opts: ShoreOptions, base?: Preset) {
  const look = resolvePreset(input, base);
  const { waveBands, swash, foam, ramp } = opts;
  const s = look.shore;
  if (waveBands === false) s.amplitude = 0;
  else Object.assign(s, waveBands);
  s.incidence = opts.incidence ?? s.incidence;
  s.setPeriod = opts.setPeriod ?? s.setPeriod;
  s.variation = opts.variation ?? s.variation;
  s.run = swash === false ? 0 : (swash?.height ?? s.run);
  if (foam === false) {
    s.rings = s.streaks = look.shoreFoam = 0;
  } else {
    s.rings = foam?.rings ?? s.rings;
    s.streaks = foam?.streaks ?? s.streaks;
    s.erosion = foam?.erosion ?? s.erosion;
    look.shoreFoam = foam?.waterline ?? look.shoreFoam;
  }
  s.shelf = ramp?.shelf ?? s.shelf;
  look.shallow = ramp?.shallow ?? look.shallow;
  look.deep = ramp?.deep ?? look.deep;
  if (opts.flow) look.flowSpeed = opts.flowScale ?? 2;
  if (s.streaks < 0 || s.run < 0 || s.rings < 0 || s.crowding < 0)
    throw Error("Invalid shore settings");
  return resolvePreset(look);
}
export function mappedFlow(shore?: ShoreOptions) {
  return Boolean(shore?.flow || (shore?.source && "baked" in shore.source));
}
// Constant currents follow the live direction knob without a terrain rebake.
class SurfaceQueries extends WaterQueries {
  direction: (() => [number, number]) | undefined;
  override addBody(body: WaterBody) {
    if (body.id === "water" && this.direction) body.flowAt = this.direction;
    return super.addBody(body);
  }
}

/** Significant amplitude (m) of the swell at full strength. */
const SWELL_SIZE = Math.sqrt(2 * SWELL.reduce((sum, { amp }) => sum + amp * amp, 0));

export class Simulation {
  readonly look: Preset;
  readonly settings: QualitySettings;
  readonly queries: WaterQueries;
  readonly bounds: MapRect;
  /** Solid walls that send waves back. */
  readonly walls = new WallSet();
  time = 0;
  /** Surf cycles, integrated at the forcing frequency (core/surf.ts). */
  cycles = 0;
  /** Crest height (m) of an average surf wave in the current frame. */
  private surfFrame = 0;
  /** Wind waves of the current frame, shared by height queries and the surface shader. */
  readonly wind = { amp: 0, dirDeg: 0, shelter: 0 };
  /** Set once the host moves the level for the first time. */
  moving: MovingLevel | undefined;
  private transition?: { from: Preset; to: Preset; duration: number; elapsed: number } | undefined;

  constructor(readonly host: HostOptions) {
    const { bounds: b, level = 0, shore = {} } = host;
    const bounds =
      "size" in b ? { x0: -b.size / 2, z0: -b.size / 2, sizeX: b.size, sizeZ: b.size } : b;
    const look = configure(host.preset ?? "lake", shore);
    const q = quality(host.quality);
    const queries = new SurfaceQueries({
      id: "water",
      priority: 0,
      level,
      flowSpeed: () => look.flowSpeed,
      swellAmp: () => presetWaves(look, this.time).swell * look.swell,
      swellFade: () => [look.swellDepth * 0.1875, look.swellDepth],
      windWaves: () => this.wind,
      surfAt: (x, z, depth, t) => this.surfAt(x, z, depth, t),
      wallAt: (x, z, depth, amp, swell, t) =>
        wallHeight(this.walls, x, z, depth, t, this.windAt(amp), swell, this.surfShape(t).cycles),
    });
    if (!mappedFlow(shore))
      queries.direction = () => {
        const angle = T.MathUtils.degToRad(look.flowDirDeg);
        return [Math.cos(angle), Math.sin(angle)];
      };

    this.queries = queries;
    this.bounds = bounds;
    this.settings = q;
    this.look = look;
  }
  /** Texels across the carried foam map, 0 when the host or the tier turns it off. */
  get foamMap() {
    const { foam } = this.host.shore ?? {};
    return foam === false || foam?.carry === false ? 0 : this.settings.foamMap;
  }
  /** Height (m) of the still water in the current frame. */
  get level() {
    return this.moving?.level ?? this.host.level ?? 0;
  }
  bakeOptions(): BakeOptions {
    const { shore = {} } = this.host;
    const options: BakeOptions = {
      ...shore,
      level: this.level,
      density: this.settings.density,
    };
    if (shore.flow) options.flowScale = shore.flowScale ?? 2;
    if (!options.worker && typeof Worker !== "undefined")
      options.worker = () => new DistanceWorker();
    return options;
  }
  load() {
    return loadWaterMaps(this.bounds, this.bakeOptions());
  }
  setPreset(preset: PresetInput, { blend = 0 } = {}) {
    const target = configure(preset, this.host.shore ?? {}, this.look);
    this.transition =
      blend > 0
        ? { from: resolvePreset(this.look), to: target, duration: blend, elapsed: 0 }
        : undefined;
    if (!this.transition) Object.assign(this.look, target);
  }

  advance(dt: number) {
    if (!Number.isFinite(dt) || dt < 0) throw Error("Expected non-negative seconds");
    if (!this.queries.ready) return;
    this.moveLevel(dt);
    this.time += dt;
    const transition = this.transition;
    if (transition) {
      transition.elapsed += dt;
      const k = transition.elapsed / transition.duration;
      Object.assign(
        this.look,
        k >= 1 ? transition.to : blendPreset(transition.from, transition.to, k),
      );
      if (k >= 1) this.transition = undefined;
    }

    const forcing = presetWaves(this.look, this.time);
    const rate = forcing.frequency / this.look.shore.period;
    this.cycles = dt < 0.5 ? this.cycles + dt * rate : this.time * rate;
    this.surfFrame = (SURF_HEIGHT * this.look.shore.amplitude * forcing.strength) / 0.35;
    this.queries.time = this.time;
    Object.assign(this.wind, presetWindWaves(this.look, this.time));
    this.walls.meet((wall) => this.waveSize(wall), dt);
    return true;
  }
  private moveLevel(dt: number) {
    const { moving } = this;
    if (!moving) return;
    const { revision } = moving;
    moving.advance(dt);
    if (moving.revision !== revision) this.beds = new WeakMap();
  }
  private beds = new WeakMap<Wall, { depth: number; sd: number }>();
  /** Size (significant amplitude, m) of the wind waves, swell and surf that reach a wall, in the
   * deepest water beside it. */
  private waveSize(wall: Wall) {
    let bed = this.beds.get(wall);
    if (!bed) {
      bed = { depth: 0, sd: 0 };
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const x = wall.x + (wall.radius + 0.5) * Math.cos(angle);
        const z = wall.z + (wall.radius + 0.5) * Math.sin(angle);
        const depth = this.queries.depthAt(x, z);
        if (depth > bed.depth) bed = { depth, sd: this.queries.shoreDistanceAt(x, z) };
      }
      this.beds.set(wall, bed);
    }
    const { depth, sd } = bed;
    const { look, wind } = this;
    const swell =
      presetWaves(look, this.time).swell *
      look.swell *
      SWELL_SIZE *
      swellFade(depth, look.swellDepth * 0.1875, look.swellDepth);
    const shoal = 1 - T.MathUtils.smoothstep(sd, 0, look.shore.reach);
    const surf = Math.min(this.surfFrame * shoal, SURF_BREAK * depth) / 2;
    return Math.hypot(wind.amp * windShelter(depth, wind.shelter), swell, surf);
  }
  /** The surf shape both renderers and the height query share at a time near the current. */
  surfShape(t = this.time): SurfShape {
    const s = this.look.shore;
    const forcing = presetWaves(this.look, this.time);
    return {
      cycles: this.cycles + ((t - this.time) * forcing.frequency) / s.period,
      rate: (2 * Math.PI * s.period) / s.setPeriod,
      incidence: s.incidence,
      variation: s.variation,
      crowding: s.crowding,
    };
  }
  private windAt(amp: number) {
    return { amp, dirDeg: this.wind.dirDeg };
  }
  private surfAt(x: number, z: number, depth: number, t: number) {
    const height = this.surfFrame;
    const s = this.look.shore;
    if (!(height > 0) || !this.queries.ready) return 0;
    const sd = this.queries.shoreDistanceAt(x, z);
    if (sd >= s.reach) return 0;
    return surfWave(
      x,
      z,
      sd,
      depth,
      this.queries.exposureAt(x, z),
      height,
      s.reach,
      this.surfShape(t),
    ).height;
  }
}
