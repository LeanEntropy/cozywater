import * as T from "three";
import type { decodeBake } from "./bake/index.js";
import {
  type Disturber,
  type InteractiveOptions,
  PatchInputs,
  type WaterPoint,
} from "./core/interactive.js";
import { type AddObstacle, obstacles, type WallSet } from "./core/outline.js";
import type { WaterLook } from "./core/params.js";
import { type Tier, tiers } from "./core/presets.js";
import { WaterQueries } from "./core/queries.js";
import { QuerySurface } from "./core/querySurface.js";
import type { MapRect } from "./core/waterMap.js";
import { applyBed, DEFAULT_BED, makeBedUniforms } from "./webgl2/bed.js";
import { addDepthFoam } from "./webgl2/depthFoam.js";
import { surfaceGrid } from "./webgl2/grid.js";
import { extendShader, type WaterHook } from "./webgl2/hooks.js";
import { InteractiveField } from "./webgl2/interactive.js";
import { PlanarReflection } from "./webgl2/reflection.js";
import type { WakeSources } from "./webgl2/sources.js";
import type { createShore } from "./webgl2/swash.js";

export { Floater } from "./core/floater.js";
export { WaterQueries } from "./core/queries.js";
export { WakeSources } from "./webgl2/sources.js";

import { type WaterEnv, WaterMaterial } from "./webgl2/waterMaterial.js";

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
interface SurfaceSettings {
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

export class WaterRenderer extends QuerySurface {
  protected field: InteractiveField | undefined;
  protected disposed = false;
  protected maps?: ReturnType<typeof decodeBake>;
  readonly queries: WaterQueries;
  readonly addObstacle: AddObstacle;
  readonly addWakeSource: WakeSources["addWakeSource"];
  addBody(body: import("./core/waterAt").WaterBody) {
    return this.queries.addBody(body);
  }
  readonly mesh: T.Mesh<T.BufferGeometry, WaterMaterial>;
  readonly reflection: PlanarReflection;
  readonly ready: Promise<void>;
  private readonly releaseDepth: () => void;
  private lastTime = -Infinity;
  private cycles = 0;
  protected readonly options: RenderOptions;
  constructor(options: RenderOptions) {
    super();
    this.options = options;
    const { reflection, shore, controls } = options;
    this.reflection = new PlanarReflection(1, true, reflection.layers, reflection.detailLayer);
    this.reflection.setSize(reflection.width, reflection.width * 0.625);
    const mat = new WaterMaterial(options.fogChunk);
    this.mesh = new T.Mesh(surfaceGrid(tiers.medium.grid), mat);
    mat.setGrid(this.mesh.geometry);
    this.mesh.renderOrder = 1;
    this.releaseDepth = addDepthFoam(this.mesh, options.depthFoam);
    mat.transparent = false;
    const { filmUniforms, shoreUniforms, contacts } = shore;
    for (const key of [
      "tRipple",
      "uShallow",
      "uSkyHorizon",
      "uSkyZenith",
      "uSunDir",
      "uSunColor",
      "uGlitter",
      "uMapOn",
      "uMapRect",
      "tMap",
    ]) {
      const uniform = mat.uniforms[key];
      if (uniform) filmUniforms[key] = uniform;
    }
    shoreUniforms.tLace.value = mat.uniforms.tFoam?.value;
    Object.assign(mat.uniforms, shoreUniforms, contacts.contactUniforms, makeBedUniforms(), {
      wakeGain: controls.wakeGain,
      showWake: controls.showWake,
    });
    this.queries = options.queries ?? new WaterQueries();
    this.addObstacle = obstacles(contacts.addObstacle, options.walls);
    this.addWakeSource = options.sources.addWakeSource.bind(options.sources);
    this.ready = options.map.then((maps) => {
      if (this.disposed) {
        maps.dispose();
        return;
      }
      this.maps = maps;
      shoreUniforms.tShore.value = maps.shore;
      this.queries.install(maps, options.bounds);
      mat.setMap(maps.tex, options.bounds);
    });
  }
  /** Replacing the patch clears moving bodies and pending splashes.
   * Returns false when disabled by the Low tier default. */
  configureInteractive(renderer: T.WebGLRenderer, tier: Tier, options: InteractiveOptions) {
    if (this.disposed) throw Error("Water disposed");
    const inputs = new PatchInputs(options, tier, this.options.shore.contacts.obstacles);
    if (!inputs.grid.resolution) {
      this.disableInteractive();
      return false;
    }
    if (
      !renderer.extensions.has("EXT_color_buffer_float") &&
      !renderer.extensions.has("EXT_color_buffer_half_float")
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
  protected setPatch(field?: InteractiveField) {
    const mat = this.mesh.material;
    const defines = { ...mat.defines };
    if (field) defines.CW_INTERACTIVE = 1;
    else delete defines.CW_INTERACTIVE;
    mat.defines = defines;
    if (field) Object.assign(mat.uniforms, field.surface);
    else {
      delete mat.uniforms.cwPatch;
      delete mat.uniforms.cwRect;
    }
    mat.needsUpdate = true;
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
  updateInteractive(renderer: T.WebGLRenderer, dt: number) {
    this.field?.update(renderer, dt);
  }
  /** Rebuild the surface grid with `segs` segments around (QualitySettings.grid). */
  setGrid(segs: number) {
    const old = this.mesh.geometry;
    if (old.userData.segs === segs) return false;
    this.mesh.geometry = surfaceGrid(segs);
    this.mesh.material.setGrid(this.mesh.geometry);
    old.dispose();
    return true;
  }
  extend(hook: WaterHook, glsl: string, uniforms: Record<string, T.IUniform> = {}) {
    const mat = this.mesh.material;
    mat.fragmentShader = extendShader(mat.fragmentShader, hook, glsl);
    Object.assign(mat.uniforms, uniforms);
    mat.needsUpdate = true;
  }
  setLighting(env: WaterEnv, shoreWhite = 0) {
    this.mesh.material.setEnv(env);
    this.options.shore.shoreUniforms.shoreLight.value
      .copy(env.bodyLight)
      .lerp(new T.Color(1, 1, 1), shoreWhite);
  }
  setSurface(look: WaterLook, t: number, s: SurfaceSettings) {
    const mat = this.mesh.material;
    mat.setDetail(s.full ? "full" : "low");
    if (this.field) mat.defines.CW_INTERACTIVE = 1;
    const { strength = 1, frequency = 1 } = s.forcing ?? {};
    this.options.shore.shoreUniforms.shoreStrength.value = strength;
    mat.setLook(look);
    mat.time = t;
    this.queries.time = t;
    const dt = t - this.lastTime;
    this.cycles =
      s.cycles ??
      (dt >= 0 && dt < 0.5
        ? this.cycles + (dt * frequency) / s.period
        : (t * frequency) / s.period);
    this.lastTime = t;
    this.options.shore.shoreUniforms.shoreCycle.value.set(
      this.cycles,
      s.reach,
      s.shelf,
      (s.full ? 0.9 : 0.6) * strength,
    );
    const u = mat.uniforms;
    if (u.uSwellAmp) u.uSwellAmp.value = s.swell;
    mat.setWindWaves(s.wind?.amp ?? 0, s.wind?.dirDeg ?? 0, s.wind?.shelter ?? 0);
    if (u.uRipple) u.uRipple.value *= s.waves;
    if (u.uChop) u.uChop.value *= s.waves;
    u.uDeep?.value.multiply(s.depthTint);
    applyBed(u, { ...DEFAULT_BED, on: 1, absorbMul: s.absorption }, s.full);
  }
  render(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    x: number,
    z: number,
    t: number,
    passes: { mirror: boolean; field: boolean },
    finish: () => void,
  ) {
    const { mesh, reflection, options } = this;
    mesh.position.set(camera.position.x, 0, camera.position.z);
    let reflected = false;
    if (passes.mirror) {
      const visible = mesh.visible;
      mesh.visible = false;
      try {
        options.reflection.onBegin?.();
        try {
          reflected = reflection.render(renderer, scene, camera);
        } finally {
          options.reflection.onEnd?.();
        }
      } finally {
        mesh.visible = visible;
      }
    }
    mesh.material.setReflection(
      reflected ? reflection.target.texture : null,
      reflection.textureMatrix,
    );
    const field = options.sources.field;
    if (passes.field) field.render(renderer, x, z, t);
    mesh.material.setWakeField(passes.field ? field.target.texture : null, field.rect);
    if (!reflected) scene.updateMatrixWorld();
    mesh.updateMatrixWorld();
    const update = scene.matrixWorldAutoUpdate;
    scene.matrixWorldAutoUpdate = false;
    try {
      finish();
    } finally {
      scene.matrixWorldAutoUpdate = update;
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disableInteractive();
    this.disposed = true;
    this.maps?.dispose();
    this.queries.clear();
    this.options.shore.contacts.dispose();
    this.options.sources.dispose();
    this.mesh.removeFromParent();
    this.mesh.material.uniforms.tBed?.value?.dispose();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
    this.reflection.dispose();
    this.releaseDepth();
  }
}
