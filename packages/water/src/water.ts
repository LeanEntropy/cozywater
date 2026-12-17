import * as T from "three";
import {
  type Disturber,
  type InteractiveOptions,
  PatchInputs,
  type WaterPoint,
} from "./core/interactive.js";
import { InteractiveField } from "./webgl2/interactive.js";

export type { Disturber, InteractiveOptions, WaterPoint } from "./core/interactive.js";

import type { WaterBackend } from "./core/backend.js";
import { deriveCalm } from "./core/params.js";
import {
  calmAt,
  type Preset,
  type PresetInput,
  type QualitySettings,
  quality,
  type Tier,
} from "./core/presets.js";
import { type HostOptions, mappedFlow, Simulation } from "./core/simulation.js";

export type { ShoreOptions } from "./core/simulation.js";

import type { WaterBody } from "./core/waterAt.js";
import { MAP_DEPTH_RANGE } from "./core/waterMap.js";
import { WaterRenderer } from "./renderer.js";
import { inject, type WaterHook } from "./webgl2/hooks.js";
import { BodyLayers } from "./webgl2/layers.js";
import { sceneLighting } from "./webgl2/lighting.js";
import { SceneSources } from "./webgl2/sceneSources.js";
import { createShore } from "./webgl2/swash.js";
import type { WaterEnv } from "./webgl2/waterMaterial.js";

export interface WaterOptions extends HostOptions {
  renderer: T.WebGLRenderer;
  fogChunk?: string;
}
export class Water extends WaterRenderer implements WaterBackend {
  readonly look: Preset;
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
  private mapVersion = 0;
  private activeDensity: number;
  private shoreWhite = 0;
  private environment: Partial<WaterEnv>;
  private field: InteractiveField | undefined;
  private tier: Tier;
  private readonly simulation: Simulation;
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
    if (typeof tier === "string") this.tier = tier;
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
    const next = await this.simulation.load();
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
    if (this.field) this.mesh.material.defines.CW_INTERACTIVE = 1;
  }
  /** Replacing the patch clears moving bodies and pending splashes.
   * Returns false when disabled by the Low tier default. */
  enableInteractive(options: InteractiveOptions) {
    if (this.disposed) throw Error("Water disposed");
    const inputs = new PatchInputs(options, this.tier, this.options.shore.contacts.obstacles);
    if (!inputs.grid.resolution) {
      this.disableInteractive();
      return false;
    }
    if (
      !this.host.renderer.extensions.has("EXT_color_buffer_float") &&
      !this.host.renderer.extensions.has("EXT_color_buffer_half_float")
    )
      throw Error("Half-float water targets unavailable");
    const field = new InteractiveField(
      inputs,
      this.options.bounds,
      this.options.shore.shoreUniforms.tShore,
    );
    this.field?.dispose();
    this.field = field;
    this.queries.ripples = inputs.samples;
    this.setPatch(field);
    return true;
  }
  private setPatch(field?: InteractiveField) {
    const mat = this.mesh.material;
    const defines = { ...mat.defines };
    if (field) defines.CW_INTERACTIVE = 1;
    else delete defines.CW_INTERACTIVE;
    this.layers.setPatch(defines, field?.surface);
  }
  disableInteractive() {
    if (!this.field) return;
    this.field.dispose();
    this.field = undefined;
    this.queries.ripples = undefined;
    this.setPatch();
  }
  addDisturber(body: Disturber) {
    if (!this.field) throw Error("Enable interactive water first");
    return this.field.inputs.addDisturber(body);
  }
  removeDisturber(body: Disturber) {
    return this.field?.inputs.removeDisturber(body) ?? false;
  }
  splash(pos: WaterPoint, strength: number, radius: number) {
    return this.field?.inputs.splash(pos, strength, radius) ?? false;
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
    if (!this.simulation.advance(dt)) return;
    const { renderer, scene, camera, reflection, wake } = this.host;
    camera.updateWorldMatrix(true, false);
    const { x, z } = camera.position;
    this.updateSurface();
    super.setLighting({ ...sceneLighting(scene), ...this.environment }, this.shoreWhite);
    this.field?.update(renderer, dt);
    this.layers.update();
    this.options.shore.contacts.updateContacts(x, z, this.activeDensity, () => {});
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
    super.dispose();
  }
}
