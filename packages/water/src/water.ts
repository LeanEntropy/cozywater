import * as T from "three";
import { foamCarry } from "./core/foamMap.js";
import type { InteractiveOptions } from "./core/interactive.js";
import { lampInputs } from "./core/lamps.js";
import type { InteractiveField } from "./webgl2/interactive.js";

export type { Disturber, InteractiveOptions, WaterPoint } from "./core/interactive.js";

import type { WaterBackend } from "./core/backend.js";

import {
  calmAt,
  type Preset,
  type PresetInput,
  presetWaves,
  type QualitySettings,
  quality,
  type Tier,
} from "./core/presets.js";
import { type LoadedMaps, type SetLevel, ShoreMaps } from "./core/shoreMaps.js";
import { type HostOptions, mappedFlow, Simulation } from "./core/simulation.js";

export type { ShoreOptions } from "./core/simulation.js";

import type { WaterBody } from "./core/waterAt.js";
import { MAP_DEPTH_RANGE } from "./core/waterMap.js";
import { WaterRenderer } from "./renderer.js";
import { FoamMap } from "./webgl2/foamMap.js";
import type { WaterHook } from "./webgl2/hooks.js";
import { BodyLayers } from "./webgl2/layers.js";
import { LevelMaps } from "./webgl2/levelMaps.js";
import { sceneLighting } from "./webgl2/lighting.js";
import { SceneSources } from "./webgl2/sceneSources.js";
import { createShore } from "./webgl2/swash.js";
import { terrainChunk } from "./webgl2/terrainChunk.js";
import { addLace } from "./webgl2/textures.js";
import type { WaterEnv } from "./webgl2/waterMaterial.js";

export interface WaterOptions extends HostOptions {
  renderer: T.WebGLRenderer;
  fogChunk?: string;
  /** Experimental WebGL2 optics. All features default to off. */
  optics?: {
    bentRay?: boolean;
    caustics?: "jacobian" | "tile";
    /** Focused sunlight multiplier. Defaults to 1. */
    causticStrength?: number;
    fineGlitter?: boolean;
    spectral?: boolean;
    /** Local glints from unobstructed point lights above water. Fixed list, live transforms,
     * colour and intensity. Uses inverse-square falloff independent of diffuse light range. */
    lamps?: readonly T.PointLight[];
  };
}
export class Water extends WaterRenderer implements WaterBackend {
  readonly look: Preset;
  private readonly lamps: ReturnType<typeof lampInputs>;
  private readonly host: WaterOptions;
  private readonly settings: QualitySettings;
  private readonly cleanup = new Map<T.Material, () => void>();
  private readonly wave = { value: new T.Vector4() };
  private readonly film = { value: new T.Vector4() };
  private readonly foam = { value: new T.Vector3() };
  private readonly sheet = { value: new T.Color() };
  private readonly white = new T.Color();

  private readonly layers: BodyLayers;
  private readonly sources: SceneSources;
  private readonly shoreMaps: ShoreMaps;
  private levelMaps?: LevelMaps;
  /** Moves the still water to another height (m), over `over` seconds of water time or at once.
   * Resolves on arrival or when a later call takes over. Needs a heightmap or mesh shore. */
  readonly setLevel: SetLevel;
  /** Reads the ground, flow and shade again after an edit. The old shore stays until it is done. */
  readonly rebake: () => Promise<void>;
  private wallVersion = 0;
  private shoreWhite = 0;
  private environment: Partial<WaterEnv>;
  private tier: Tier;
  private readonly simulation: Simulation;
  private foamMap?: FoamMap | undefined;
  constructor(host: WaterOptions) {
    const { scene, level = 0, reflection = {}, wake = {} } = host;
    const simulation = new Simulation(host);
    const { bounds, look, queries, settings: q } = simulation;
    const mirror = reflection || {};
    const field = wake || {};
    const sources = new SceneSources(q.wake, field.window, field.maxSources);
    super({
      bounds,
      queries,
      sources,
      walls: simulation.walls,
      shore: createShore(bounds),
      map: simulation.load(),
      ...(host.fogChunk !== undefined ? { fogChunk: host.fogChunk } : {}),
      reflection: { width: q.mirror, layers: mirror.layers ?? [0], ...mirror },
      controls: { wakeGain: { value: 1 }, showWake: { value: false } },
      depthFoam: () => q.contactFoam,
    });
    this.host = host;
    this.tier = typeof host.quality === "string" ? host.quality : "medium";
    this.simulation = simulation;
    this.sources = sources;
    this.layers = new BodyLayers(this.mesh, queries, bounds);
    const owner = { ready: () => this.ready, disposed: () => this.disposed, show: this.show };
    this.shoreMaps = new ShoreMaps(simulation, owner);
    ({ setLevel: this.setLevel, rebake: this.rebake } = this.shoreMaps);
    this.look = look;
    this.settings = q;
    this.environment = host.environment === "auto" ? {} : (host.environment ?? {});
    const mat = this.mesh.material;
    mat.fragmentShader = `#define CW_CONTROLS 1\n${mat.fragmentShader}`;
    // The vertex stage raises the travelling surf crests the height query returns.
    mat.defines.CW_SURF = 1;
    const optics = host.optics;
    if (optics?.bentRay) mat.defines.CW_BENT = 1;
    if (optics?.caustics === "jacobian") mat.defines.CW_FOCUS = 1;
    if (optics?.caustics === "tile") mat.defines.CW_TILE = 1;
    if (optics?.caustics)
      mat.defines.CW_CAUSTIC_STRENGTH = Math.max(0, optics.causticStrength ?? 1);
    if (optics?.fineGlitter) mat.defines.CW_FINE = 1;
    if (optics?.spectral) mat.defines.CW_SPECTRAL = 1;
    this.lamps = lampInputs(optics?.lamps);
    if (this.lamps.length) {
      mat.defines.CW_LAMPS = this.lamps.length;
      mat.uniforms.uLampPos = { value: this.lamps.map((l) => l.position) };
      mat.uniforms.uLampColor = { value: this.lamps.map((l) => l.radiance) };
    }
    mat.level = this.reflection.level = level;
    mat.defaultDepth = MAP_DEPTH_RANGE;
    const shared = { cwWave: this.wave, cwFilm: this.film, cwSheet: this.sheet };
    Object.assign(mat.uniforms, shared, { cwFoam: this.foam });
    Object.assign(this.options.shore.filmUniforms, shared);
    this.resize(q);
    scene.add(this.mesh);
  }
  /** Height (m) of the still water in the current frame. */
  get level() {
    return this.simulation.level;
  }
  override addBody(body: WaterBody) {
    // A body without its own wind shares the weather of the base water.
    const wind = () => this.simulation.wind;
    return this.layers.add(
      body.windWaves ? body : { ...body, windWaves: wind },
      this.settings.density,
    );
  }
  override extend(hook: WaterHook, glsl: string, uniforms: Record<string, T.IUniform> = {}) {
    if (this.layers.count) this.layers.extend(hook, glsl, uniforms);
    else super.extend(hook, glsl, uniforms);
  }
  override shoreDistanceAt(x: number, z: number) {
    return this.layers.count ? this.layers.distance(x, z) : super.shoreDistanceAt(x, z);
  }
  /** Render switches take effect immediately. Await for a changed SDF density.
   * Existing water remains visible while the replacement field bakes. */
  async setQuality(tier: Tier | Partial<QualitySettings>) {
    const q = quality(tier, this.settings);
    if (this.disposed) throw Error("Water disposed");
    if (typeof tier === "string") this.tier = tier;
    Object.assign(this.settings, q);
    this.resize(q);
    await this.shoreMaps.refit();
  }
  private readonly show = (next: LoadedMaps) => {
    const { bounds, shore } = this.options;
    const previous = this.maps;
    this.maps = next;
    shore.shoreUniforms.tShore.value = next.shore;
    this.queries.clear();
    this.queries.install(next, bounds, this.simulation.moving);
    this.layers.reinstall();
    this.mesh.material.setMap(next.tex, bounds);
    this.foamMap?.clock.reset();
    previous?.dispose();
  };
  private followLevel({ moving, level } = this.simulation) {
    if (!moving || !this.maps) return;
    this.mesh.material.level = this.reflection.level = level;
    this.levelMaps ??= new LevelMaps(this.mesh.material.uniforms, moving);
    this.levelMaps.update(this.host.renderer, this.maps.tex);
  }
  private resize(q: QualitySettings) {
    const mirror = this.host.reflection || {};
    const aspect = this.host.camera.aspect;
    const w =
      mirror.scale === undefined ? q.mirror : this.host.renderer.domElement.width * mirror.scale;
    this.reflection.setSize(w, w / aspect);
    if (mirror.detailLayer !== undefined) this.reflection.detail = q.detail;
    this.options.sources.field.target.setSize(q.wake, q.wake);
    if (this.setGrid(q.grid)) this.layers.setGeometry(this.mesh.geometry);
    this.mesh.material.setDetail(q.full ? "full" : "low");
    if (this.field) this.mesh.material.defines.CW_INTERACTIVE = 1;
  }
  /** Replacing the patch clears moving bodies and pending splashes.
   * Returns false when disabled by the Low tier default. */
  enableInteractive(options: InteractiveOptions) {
    return this.configureInteractive(this.host.renderer, this.tier, options);
  }
  protected override setPatch(field?: InteractiveField) {
    const mat = this.mesh.material;
    const defines = { ...mat.defines };
    if (field) defines.CW_INTERACTIVE = 1;
    else delete defines.CW_INTERACTIVE;
    this.layers.setPatch(defines, field?.surface);
  }
  setPreset(preset: PresetInput, options?: { blend?: number }) {
    this.simulation.setPreset(preset, options);
  }
  setEnvironment(env: Partial<WaterEnv> | "auto") {
    this.shoreWhite = 0;
    this.environment = env === "auto" ? {} : { ...this.environment, ...env };
  }
  override setLighting(env: WaterEnv, white = 0) {
    this.shoreWhite = white;
    this.environment = env;
    super.setLighting(env, white);
  }
  private updateSurface() {
    const { shore = {} } = this.host;
    const { look, settings: q, time: t } = this.simulation;
    const s = look.shore;
    const calm = calmAt(look, t);
    const forcing = presetWaves(look, t);
    this.setSurface({ ...look, calm }, t, {
      full: q.full,
      period: s.period,
      forcing,
      reach: s.reach,
      shelf: s.shelf,
      swell: forcing.swell * look.swell,
      wind: this.simulation.wind,
      waves: 1,
      depthTint: this.white,
      absorption: 1,
      cycles: this.simulation.cycles,
    });
    const current = this.mesh.material.uniforms.uFlow;
    if (current && !mappedFlow(shore)) {
      const angle = T.MathUtils.degToRad(look.flowDirDeg);
      current.value.set(Math.cos(angle) * look.flowSpeed, Math.sin(angle) * look.flowSpeed);
    }
    this.options.shore.shoreUniforms.shoreCycle.value.w =
      (q.full ? s.run : Math.min(0.6, s.run)) * forcing.strength;
    this.wave.value.set(
      (2 * Math.PI * s.period) / s.setPeriod,
      s.incidence,
      s.variation,
      s.amplitude / 0.35,
    );
    this.film.value.set(
      this.simulation.level,
      shore.swash === false || shore.swash?.lace === false || shore.foam === false ? 0 : 1,
      s.crowding,
      shore.ramp?.sheet ? 1 : 0,
    );
    this.foam.value.set(1, s.erosion, shore.foam === false ? 0 : 1);
    if (shore.ramp?.sheet) this.sheet.value.set(shore.ramp.sheet);
    this.options.shore.contacts.setFoam(s.rings, s.streaks, forcing.strength);
  }
  /** Breaking waves leave foam in a map the surface and the sand share (core/foamMap.ts). */
  private carryFoam(dt: number) {
    if (!this.queries.ready) return;
    const { renderer, camera } = this.host;
    const size = this.simulation.foamMap;
    const weight = size ? foamCarry(this.look, this.simulation.time) : 0;
    if (this.foamMap && this.foamMap.clock.resolution !== size) {
      this.foamMap.dispose();
      this.foamMap = undefined;
    }
    if (!this.foamMap) {
      if (
        !weight ||
        (!renderer.extensions.has("EXT_color_buffer_float") &&
          !renderer.extensions.has("EXT_color_buffer_half_float"))
      )
        return;
      const { uniforms } = this.mesh.material;
      addLace(uniforms.tFoam?.value);
      this.foamMap = new FoamMap(size, uniforms);
    }
    this.foamMap.update(renderer, dt, camera.position, this.simulation.cycles, weight);
  }
  /** Call once before the host renders. Offscreen passes never run inside a mirror draw. */
  update(dt: number) {
    if (this.disposed) throw Error("Water disposed");
    if (!this.simulation.advance(dt)) return;
    const { renderer, scene, camera, reflection, wake } = this.host;
    camera.updateWorldMatrix(true, false);
    const { x, z } = camera.position;
    this.followLevel();
    for (const lamp of this.lamps) lamp.update();
    const { walls } = this.simulation;
    if (this.wallVersion !== walls.version) {
      this.wallVersion = walls.version;
      this.mesh.material.setWalls(walls);
    }
    if (walls.size) {
      const { time, wind, cycles } = this.simulation;
      this.mesh.material.setWallWaves(walls, time, wind.dirDeg, cycles);
    }
    this.updateSurface();
    this.carryFoam(dt);
    super.setLighting({ ...sceneLighting(scene), ...this.environment }, this.shoreWhite);
    this.field?.update(renderer, dt);
    this.layers.update();
    this.options.shore.contacts.updateContacts(x, z, this.shoreMaps.stamp, () => {});
    const focus = wake === false ? camera.position : this.sources.focus(camera.position);
    if (wake !== false)
      this.sources.update(focus.x, focus.z, this.simulation.time, (a, b) => {
        const v = this.sample(a, b);
        return { x: v.flowX, z: v.flowZ };
      });
    this.render(
      renderer,
      scene,
      camera,
      focus.x,
      focus.z,
      this.simulation.time,
      { mirror: reflection !== false, field: wake !== false },
      () => {},
    );
  }
  /** Prepend these definitions, then call cwSwashVertex(position) in the
   * vertex shader and cwSwashFragment(litRGB) before fog in the fragment. */
  terrainSwashChunk() {
    return terrainChunk(this.options.shore);
  }
  applySwash(material: T.Material) {
    if (this.cleanup.has(material)) return;
    if (this.host.shore?.swash !== false) {
      const surface = this.mesh.material;
      surface.transparent = true;
      surface.forceSinglePass = true;
      surface.defines.CW_SAND = 1;
      surface.needsUpdate = true;
    }
    const old = material.onBeforeCompile;
    const key = material.customProgramCacheKey;
    const cache = key.call(material);
    material.onBeforeCompile = (shader, renderer) => {
      old.call(material, shader, renderer);
      this.options.shore.bankFilm(shader, true);
      shader.fragmentShader = `#define CW_CONTROLS 1\n${shader.fragmentShader}`;
    };
    material.customProgramCacheKey = () => `${cache}|cozywater-swash`;
    material.needsUpdate = true;
    this.cleanup.set(material, () => {
      material.onBeforeCompile = old;
      material.customProgramCacheKey = key;
      material.needsUpdate = true;
    });
  }
  debugState() {
    return {
      time: this.simulation.time,
      ready: this.queries.ready,
      bodies: this.layers.count + 1,
      shoreWidth: this.maps?.shore.image.width,
      quality: { ...this.settings },
      sources: this.sources.field.drawn,
      trail: this.sources.field.trailCount,
      level: this.mesh.material.level,
    };
  }
  override dispose() {
    for (const restore of this.cleanup.values()) restore();
    this.cleanup.clear();
    this.disableInteractive();
    this.layers.dispose();
    this.foamMap?.dispose();
    this.levelMaps?.dispose();
    this.shoreMaps.dispose();
    super.dispose();
  }
}
