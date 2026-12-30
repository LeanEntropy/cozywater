import {
  type Disturber,
  type InteractiveOptions,
  PatchInputs,
  type WaterPoint,
} from "./core/interactive.js";
import { FoamField } from "./tsl/foamMap.js";
import { InteractiveField } from "./tsl/interactive.js";

export type { Disturber, InteractiveOptions, WaterPoint } from "./core/interactive.js";

import * as T from "three";
import type { NodeMaterial, WebGPURenderer } from "three/webgpu";
import type { WaterBackend } from "./core/backend.js";
import { foamCarry } from "./core/foamMap.js";
import { type AddObstacle, obstacles } from "./core/outline.js";
import {
  type PresetInput,
  presetWaves,
  type QualitySettings,
  quality,
  type Tier,
} from "./core/presets.js";
import { QuerySurface } from "./core/querySurface.js";
import { type LoadedMaps, type SetLevel, ShoreMaps } from "./core/shoreMaps.js";
import { type HostOptions, Simulation } from "./core/simulation.js";
import { SceneTracker } from "./core/sources.js";
import { LevelMaps } from "./tsl/levelMaps.js";
import { PlanarMirror } from "./tsl/reflection.js";
import { surface } from "./tsl/surface.js";
import { WakeField } from "./tsl/wakeField.js";
import { createContacts } from "./webgl2/contacts.js";
import { surfaceGrid } from "./webgl2/grid.js";
import { sceneLighting } from "./webgl2/lighting.js";
import { addLace } from "./webgl2/textures.js";
import type { WaterEnv } from "./webgl2/waterMaterial.js";

export { Floater } from "./buoyancy.js";
export type { FoamTrailOptions } from "./core/foamTrail.js";
export * from "./core/presets.js";
export type { LevelOptions, SetLevel } from "./core/shoreMaps.js";
export type { ShoreOptions } from "./core/simulation.js";
export type { WaterEnv };
export interface WaterOptions extends HostOptions {
  renderer: WebGPURenderer;
  /** Experimental shallow water optics. All features default to off. */
  optics?: {
    bentRay?: boolean;
    caustics?: "tile";
    /** Focused sunlight multiplier. Defaults to 1. */
    causticStrength?: number;
    fineGlitter?: boolean;
    spectral?: boolean;
    /** Local glints from unobstructed point lights above water. Fixed list, live transforms,
     * colour and intensity. Uses inverse-square falloff independent of diffuse light range. */
    lamps?: readonly T.PointLight[];
  };
}

export class Water extends QuerySurface implements WaterBackend {
  private readonly simulation;
  readonly queries;
  readonly look;
  readonly mesh;
  readonly ready;
  private readonly sources;
  readonly addWakeSource: SceneTracker<WakeField>["addWakeSource"];
  private readonly contacts;
  readonly addObstacle: AddObstacle;
  private readonly nodes;
  private readonly mirror;
  private environment: Partial<WaterEnv> = {};
  private readonly shore = { value: null as T.DataTexture | null };
  private readonly shoreMaps: ShoreMaps;
  private levelMaps: LevelMaps | undefined;
  /** Moves the still water to another height (m), over `over` seconds of water time or at once.
   * Resolves on arrival or when a later call takes over. Needs a heightmap or mesh shore. */
  readonly setLevel: SetLevel;
  /** Reads the ground, flow and shade again after an edit. The old shore stays until it is done. */
  readonly rebake: () => Promise<void>;
  private maps?: Awaited<ReturnType<Simulation["load"]>>;
  private disposed = false;
  private version = 0;
  private field: InteractiveField | undefined;
  private foamMap: FoamField | undefined;
  private tier: Tier;
  private shoreWhite = 0;

  constructor(private readonly host: WaterOptions) {
    super();
    this.tier = typeof host.quality === "string" ? host.quality : "medium";
    const sim = new Simulation(host);
    this.simulation = sim;
    this.look = sim.look;
    this.queries = sim.queries;
    this.setEnvironment(host.environment ?? "auto");
    const wake = host.wake || {};
    const sources = new SceneTracker(
      (texture) => new WakeField(texture, sim.settings.wake, wake.window, wake.maxSources),
    );
    this.sources = sources;
    this.addWakeSource = sources.addWakeSource.bind(sources);
    this.contacts = createContacts(sim.bounds, { tShore: this.shore });
    this.addObstacle = obstacles(this.contacts.addObstacle, sim.walls);
    this.mirror = new PlanarMirror(host);
    this.nodes = surface(sim, this.contacts, this.mirror, sources.field, host.optics);
    this.mesh = new T.Mesh(surfaceGrid(sim.settings.grid), this.nodes.material);
    this.nodes.setGrid(this.mesh.geometry);
    this.mesh.visible = false;
    this.mesh.renderOrder = 1;
    host.scene.add(this.mesh);
    this.ready = sim.load().then((maps) => (this.disposed ? maps.dispose() : this.show(maps)));
    const owner = { ready: () => this.ready, disposed: () => this.disposed, show: this.show };
    this.shoreMaps = new ShoreMaps(sim, owner);
    ({ setLevel: this.setLevel, rebake: this.rebake } = this.shoreMaps);
  }
  /** Height (m) of the still water in the current frame. */
  get level() {
    return this.simulation.level;
  }
  private readonly show = (maps: LoadedMaps) => {
    this.queries.clear();
    this.queries.install(maps, this.simulation.bounds, this.simulation.moving);
    this.shore.value = maps.shore;
    this.nodes.map.value = maps.tex;
    this.nodes.shore.value = maps.shore;
    this.foamMap?.clock.reset();
    this.maps?.dispose();
    this.maps = maps;
  };
  private followLevel({ moving } = this.simulation) {
    if (!moving || !this.maps) return;
    this.levelMaps ??= new LevelMaps(moving);
    const live = this.levelMaps.update(this.host.renderer, this.maps.tex);
    if (!live) return;
    this.nodes.map.value = live.depth;
    this.nodes.shore.value = live.shore;
    this.shore.value = live.shore as unknown as T.DataTexture;
  }
  async setQuality(tier: Tier | Partial<QualitySettings>) {
    if (this.disposed) throw Error("Water disposed");
    const version = ++this.version;
    await this.ready;
    if (this.disposed || version !== this.version) return;
    const q = this.simulation.settings;
    if (typeof tier === "string") this.tier = tier;
    Object.assign(q, quality(tier, q));
    this.sources.field.target.setSize(q.wake, q.wake);
    if (this.mesh.geometry.userData.segs !== q.grid) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = surfaceGrid(q.grid);
      this.nodes.setGrid(this.mesh.geometry);
    }
    await this.shoreMaps.refit();
  }
  /** Replacing the patch clears moving bodies and pending splashes.
   * Returns false when disabled by the Low tier default. */
  enableInteractive(options: InteractiveOptions) {
    if (this.disposed) throw Error("Water disposed");
    const inputs = new PatchInputs(options, this.tier, this.contacts.obstacles);
    if (!inputs.grid.resolution) {
      this.disableInteractive();
      return false;
    }

    const field = new InteractiveField(inputs, this.simulation.bounds, this.shore);
    this.field?.dispose();
    this.field = field;
    this.queries.ripples = inputs.samples;
    this.nodes.setPatch(field);
    return true;
  }
  disableInteractive() {
    if (!this.field) return;
    this.field.dispose();
    this.field = undefined;
    this.queries.ripples = undefined;
    this.nodes.setPatch();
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
  setEnvironment(env: Partial<WaterEnv> | "auto") {
    this.shoreWhite = 0;
    this.environment = env === "auto" ? {} : { ...this.environment, ...env };
  }
  setLighting(env: WaterEnv, white = 0) {
    this.shoreWhite = white;
    this.environment = env;
  }
  setPreset(preset: PresetInput, options?: { blend?: number }) {
    this.simulation.setPreset(preset, options);
  }
  /** Breaking waves leave foam in a map the surface and the sand share (core/foamMap.ts). */
  private carryFoam(dt: number) {
    if (!this.maps) return;
    const sim = this.simulation;
    const size = sim.foamMap;
    const weight = size ? foamCarry(this.look, sim.time) : 0;
    if (this.foamMap && this.foamMap.clock.resolution !== size) {
      this.foamMap.dispose();
      this.foamMap = undefined;
    }
    if (!this.foamMap) {
      if (!weight) return;
      const { bands, map, shore } = this.nodes;
      addLace(bands.foam.value as T.DataTexture);
      this.foamMap = new FoamField(size, bands, map, shore, sim.bounds);
    }
    this.foamMap.update(this.host.renderer, dt, this.host.camera.position, sim.cycles, weight);
  }
  update(dt: number) {
    if (this.disposed) throw Error("Water disposed");
    const sim = this.simulation;
    if (!sim.advance(dt)) return;
    const { camera, scene, wake } = this.host;
    camera.updateWorldMatrix(true, false);
    const { x, z } = camera.position;
    this.mesh.position.set(x, 0, z);
    this.mesh.visible = true;
    this.followLevel();
    this.nodes.update({ ...sceneLighting(scene), ...this.environment }, this.shoreWhite);
    this.carryFoam(dt);
    this.nodes.planar.value = this.mirror.render(this.mesh, sim.settings, sim.level) ? 1 : 0;
    this.contacts.setFoam(
      this.look.shore.rings,
      this.look.shore.streaks,
      presetWaves(this.look, sim.time).strength,
    );
    this.contacts.updateContacts(x, z, this.shoreMaps.stamp, () => {});
    this.field?.update(this.host.renderer, dt);
    if (wake !== false) {
      const focus = this.sources.focus(camera.position);
      this.sources.update(focus.x, focus.z, sim.time, (a, b) => {
        const v = this.sample(a, b);
        return { x: v.flowX, z: v.flowZ };
      });
      this.sources.field.render(this.host.renderer, focus.x, focus.z, sim.time);
      this.nodes.drawFoamTrail(this.host.renderer);
    }
  }
  /** Composite the water sheet over illuminated terrain before fog. */
  applyShore(material: NodeMaterial) {
    if (this.disposed) throw Error("Water disposed");
    if (this.host.shore?.swash !== false) {
      this.nodes.sand.value = 1;
      this.mesh.material.transparent = true;
      this.mesh.material.forceSinglePass = true;
      this.mesh.material.needsUpdate = true;
    }
    this.nodes.film.apply(material);
  }
  debugState() {
    return {
      time: this.simulation.time,
      ready: this.queries.ready,
      bodies: 1,
      shoreWidth: this.maps?.shore.image.width,
      quality: { ...this.simulation.settings },
      sources: this.sources.field.drawn,
      trail: this.sources.field.trailCount,
      level: this.level,
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.queries.ripples = undefined;
    this.field?.dispose();
    this.foamMap?.dispose();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.nodes.film.dispose();
    this.nodes.dispose();
    this.mirror.target.dispose();
    this.sources.dispose();
    this.contacts.dispose();
    this.maps?.dispose();
    this.levelMaps?.dispose();
    this.shoreMaps.dispose();
    this.queries.clear();
  }
}
