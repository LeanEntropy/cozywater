import * as T from "three";
import DistanceWorker from "./bake/distance.worker?worker&inline";
import { type BakeOptions, loadWaterMaps } from "./bake/index.js";
import { deriveCalm } from "./core/params.js";
import {
  blendPreset,
  calmAt,
  type Preset,
  type PresetInput,
  type QualitySettings,
  quality,
  resolvePreset,
  type Tier,
} from "./core/presets.js";
import { WaterQueries } from "./core/queries.js";
import type { WaterBody } from "./core/waterAt.js";
import { MAP_DEPTH_RANGE, type MapRect } from "./core/waterMap.js";
import { WaterRenderer } from "./renderer.js";
import { inject, type WaterHook } from "./webgl2/hooks.js";
import { BodyLayers } from "./webgl2/layers.js";
import { sceneLighting } from "./webgl2/lighting.js";
import { SceneSources } from "./webgl2/sceneSources.js";
import { createShore } from "./webgl2/swash.js";
import type { WaterEnv } from "./webgl2/waterMaterial.js";

export interface ShoreOptions extends Omit<BakeOptions, "level" | "density"> {
  waveBands?: false | { period?: number; reach?: number; crowding?: number; amplitude?: number };
  incidence?: number;
  setPeriod?: number;
  variation?: number;
  swash?: false | { height?: number; lace?: boolean };
  foam?: false | { waterline?: number; rings?: number; streaks?: number; erosion?: number };
  ramp?: { sheet?: string; shallow?: string; deep?: string; shelf?: number };
}
export interface WaterOptions {
  renderer: T.WebGLRenderer;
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
  fogChunk?: string;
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
function mappedFlow(shore?: ShoreOptions) {
  return Boolean(shore?.flow || (shore?.source && "baked" in shore.source));
}
// Constant currents follow the live direction knob without a terrain rebake.
class SurfaceQueries extends WaterQueries {
  direction: (() => [number, number]) | undefined;
  override addBody(body: WaterBody) {
    return super.addBody(
      body.id === "water" && this.direction ? { ...body, flowAt: this.direction } : body,
    );
  }
}
function bakeOptions(host: WaterOptions, q: QualitySettings): BakeOptions {
  const shore = host.shore ?? {};
  const options: BakeOptions = { ...shore, level: host.level ?? 0, density: q.density };
  if (shore.flow) options.flowScale = shore.flowScale ?? 2;
  if (!options.worker && typeof Worker !== "undefined") options.worker = () => new DistanceWorker();
  return options;
}

export class Water extends WaterRenderer {
  readonly look: Preset;
  private readonly host: WaterOptions;
  private readonly settings: QualitySettings;
  private readonly cleanup = new Map<T.Material, () => void>();
  private readonly wave = { value: new T.Vector4() };
  private readonly film = { value: new T.Vector4() };
  private readonly foam = { value: new T.Vector3() };
  private readonly sheet = { value: new T.Color() };
  private readonly white = new T.Color();
  private time = 0;
  private readonly layers: BodyLayers;
  private readonly sources: SceneSources;
  private mapVersion = 0;
  private activeDensity: number;
  private shoreWhite = 0;
  private environment: Partial<WaterEnv>;
  private transition?: { from: Preset; to: Preset; duration: number; elapsed: number } | undefined;

  constructor(host: WaterOptions) {
    const { bounds: b, scene, level = 0, shore = {}, reflection = {}, wake = {} } = host;
    const bounds =
      "size" in b ? { x0: -b.size / 2, z0: -b.size / 2, sizeX: b.size, sizeZ: b.size } : b;
    const look = configure(host.preset ?? "lake", shore);
    const q = quality(host.quality);
    const mirror = reflection || {};
    const field = wake || {};
    const queries = new SurfaceQueries({
      id: "water",
      priority: 0,
      level,
      flowSpeed: () => look.flowSpeed,
      swellAmp: () => deriveCalm(calmAt(look, this.time)).swell * look.swell,
      swellFade: () => [look.swellDepth * 0.1875, look.swellDepth],
    });
    if (!mappedFlow(shore))
      queries.direction = () => {
        const angle = T.MathUtils.degToRad(look.flowDirDeg);
        return [Math.cos(angle), Math.sin(angle)];
      };
    const sources = new SceneSources(q.wake, field.window, field.maxSources);
    super({
      bounds,
      queries,
      sources,
      shore: createShore(bounds),
      map: loadWaterMaps(bounds, bakeOptions(host, q)),
      ...(host.fogChunk !== undefined ? { fogChunk: host.fogChunk } : {}),
      reflection: { width: q.mirror, layers: mirror.layers ?? [0], ...mirror },
      controls: { wakeGain: { value: 1 }, showWake: { value: false } },
      depthFoam: () => q.contactFoam,
    });
    this.host = host;
    this.sources = sources;
    this.layers = new BodyLayers(this.mesh, queries, bounds);
    this.activeDensity = q.density;
    this.look = look;
    this.settings = q;
    this.environment = host.environment === "auto" ? {} : (host.environment ?? {});
    const mat = this.mesh.material;
    mat.fragmentShader = `#define CW_CONTROLS 1\n${mat.fragmentShader}`;
    mat.level = this.reflection.level = level;
    mat.defaultDepth = MAP_DEPTH_RANGE;
    const shared = { cwWave: this.wave, cwFilm: this.film, cwSheet: this.sheet };
    Object.assign(mat.uniforms, shared, { cwFoam: this.foam });
    Object.assign(this.options.shore.filmUniforms, shared);
    this.resize(q);
    scene.add(this.mesh);
  }
  override addBody(body: WaterBody) {
    return this.layers.add(body, this.settings.density);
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
    const version = ++this.mapVersion;
    if (this.disposed) throw Error("Water disposed");
    Object.assign(this.settings, q);
    this.resize(q);
    const source = this.host.shore?.source;
    if (
      this.activeDensity === q.density ||
      (source && ("sdf" in source || ("resolution" in source && source.resolution !== undefined)))
    )
      return;
    await this.ready;
    if (this.disposed || version !== this.mapVersion) return;
    const { bounds, shore } = this.options;
    const next = await loadWaterMaps(bounds, bakeOptions(this.host, q));
    if (this.disposed || version !== this.mapVersion) {
      next.dispose();
      return;
    }
    const previous = this.maps;
    this.maps = next;
    this.activeDensity = q.density;
    shore.shoreUniforms.tShore.value = next.shore;
    this.queries.clear();
    this.queries.install(next, bounds);
    this.layers.reinstall();
    this.mesh.material.setMap(next.tex, bounds);
    previous?.dispose();
  }
  private resize(q: QualitySettings) {
    const mirror = this.host.reflection || {};
    const aspect = this.host.camera.aspect;
    const w =
      mirror.scale === undefined ? q.mirror : this.host.renderer.domElement.width * mirror.scale;
    this.reflection.setSize(w, w / aspect);
    if (mirror.detailLayer !== undefined) this.reflection.detail = q.detail;
    this.options.sources.field.target.setSize(q.wake, q.wake);
    this.mesh.material.setDetail(q.full ? "full" : "low");
  }
  setPreset(preset: PresetInput, { blend = 0 } = {}) {
    const target = configure(preset, this.host.shore ?? {}, this.look);
    this.transition =
      blend > 0
        ? { from: resolvePreset(this.look), to: target, duration: blend, elapsed: 0 }
        : undefined;
    if (!this.transition) Object.assign(this.look, target);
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
    const { look, settings: q, time: t } = this;
    const s = look.shore;
    const calm = calmAt(look, t);
    this.setSurface({ ...look, calm }, t, {
      full: q.full,
      period: s.period,
      reach: s.reach,
      shelf: s.shelf,
      swell: deriveCalm(calm).swell * look.swell,
      waves: 1,
      depthTint: this.white,
      absorption: 1,
    });
    const current = this.mesh.material.uniforms.uFlow;
    if (current && !mappedFlow(shore)) {
      const angle = T.MathUtils.degToRad(look.flowDirDeg);
      current.value.set(Math.cos(angle) * look.flowSpeed, Math.sin(angle) * look.flowSpeed);
    }
    this.options.shore.shoreUniforms.shoreCycle.value.w = q.full ? s.run : Math.min(0.6, s.run);
    this.wave.value.set(
      (2 * Math.PI * s.period) / s.setPeriod,
      s.incidence,
      s.variation,
      s.amplitude / 0.35,
    );
    this.film.value.set(
      this.host.level ?? 0,
      shore.swash === false || shore.swash?.lace === false || shore.foam === false ? 0 : 1,
      s.crowding,
      shore.ramp?.sheet ? 1 : 0,
    );
    this.foam.value.set(1, s.erosion, shore.foam === false ? 0 : 1);
    if (shore.ramp?.sheet) this.sheet.value.set(shore.ramp.sheet);
    this.options.shore.contacts.setFoam(s.rings, s.streaks);
  }
  /** Call once before the host renders. Offscreen passes never run inside a mirror draw. */
  update(dt: number) {
    if (this.disposed) throw Error("Water disposed");
    if (!Number.isFinite(dt) || dt < 0) throw Error("Expected non-negative seconds");
    if (!this.queries.ready) return;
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
    const { renderer, scene, camera, reflection, wake } = this.host;
    camera.updateWorldMatrix(true, false);
    const { x, z } = camera.position;
    this.updateSurface();
    super.setLighting({ ...sceneLighting(scene), ...this.environment }, this.shoreWhite);
    this.layers.update();
    this.options.shore.contacts.updateContacts(x, z, this.activeDensity, () => {});
    const focus = wake === false ? camera.position : this.sources.focus(camera.position);
    if (wake !== false)
      this.sources.update(focus.x, focus.z, this.time, (a, b) => {
        const v = this.sample(a, b);
        return { x: v.flowX, z: v.flowZ };
      });
    this.render(
      renderer,
      scene,
      camera,
      focus.x,
      focus.z,
      this.time,
      { mirror: reflection !== false, field: wake !== false },
      () => {},
    );
  }
  /** Prepend these definitions, then call cwSwashVertex(position) in the
   * vertex shader and cwSwashFragment(litRGB) before fog in the fragment. */
  terrainSwashChunk() {
    const shader = {
      vertexShader: "void cwSwashVertex(vec3 transformed){\n#include <begin_vertex>\n}",
      fragmentShader:
        "void cwSwashFragment(inout vec3 outgoingLight){\n#include <opaque_fragment>\n}",
      uniforms: {},
    } as T.WebGLProgramParametersWithUniforms;
    this.options.shore.bankFilm(shader, true);
    return {
      uniforms: shader.uniforms,
      vertex: inject(shader.vertexShader, "#include <begin_vertex>", ""),
      fragment: `#define CW_CONTROLS 1\n${inject(shader.fragmentShader, "#include <opaque_fragment>", "")}\n#undef shorePoint\n`,
    };
  }
  applySwash(material: T.Material) {
    if (this.cleanup.has(material)) return;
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
      time: this.time,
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
    this.layers.dispose();
    super.dispose();
  }
}
