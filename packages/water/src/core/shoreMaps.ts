import { LevelGround, readGround } from "../bake/ground.js";
import { densityOf, loadWaterMaps } from "../bake/sources.js";
import { levelKey, MovingLevel } from "./movingLevel.js";
import type { Simulation } from "./simulation.js";

export type LoadedMaps = Awaited<ReturnType<Simulation["load"]>>;
export interface LevelOptions {
  /** Seconds of water time the move takes. Without it the level changes in one step. */
  over?: number;
}
export type SetLevel = (level: number, options?: LevelOptions) => Promise<void>;

interface Owner {
  /** Settles when the first maps are in place. */
  ready(): Promise<void>;
  disposed(): boolean;
  /** Puts new maps in place of the old ones and disposes those. */
  show(maps: LoadedMaps): void;
}

/** Replaces the baked maps of a running water: after a quality change, for new terrain and for a
 * level that moves. The old maps stay in use until the new ones are complete. */
export class ShoreMaps {
  private version = 0;
  private shows = 0;
  private density: number;
  private latest: Promise<void> = Promise.resolve();
  private stale = false;
  private started = false;
  constructor(
    private readonly sim: Simulation,
    private readonly owner: Owner,
  ) {
    this.density = this.wanted;
  }
  /** Changes with the baked maps in use. */
  get stamp() {
    return this.shows + (this.sim.moving?.brackets ?? 0);
  }
  dispose() {
    this.sim.moving?.dispose();
  }
  private get wanted() {
    const { host, bounds, settings } = this.sim;
    return densityOf(host.shore?.source, bounds, settings.density);
  }
  /** After a quality change: bakes again if it needs another resolution. */
  async refit() {
    if (this.density !== this.wanted) await this.reload();
  }
  readonly rebake = async () => {
    if (this.owner.disposed()) throw Error("Water disposed");
    this.stale = true;
    return this.reload();
  };
  readonly setLevel: SetLevel = async (level, { over = 0 } = {}) => {
    const { sim, owner } = this;
    if (owner.disposed()) throw Error("Water disposed");
    if (!Number.isFinite(level) || !Number.isFinite(over) || over < 0)
      throw Error("Expected a finite level and non-negative seconds");
    const source = sim.host.shore?.source;
    if (source && !("heightmap" in source || "mesh" in source))
      throw Error("A changing level needs a heightmap or mesh shore");
    sim.moving ??= new MovingLevel(sim.level, sim.bounds);
    const there = sim.moving.go(level, over);
    if (!this.started) {
      this.started = true;
      try {
        await this.reload();
      } catch (error) {
        this.started = false;
        sim.moving.fail(error);
      }
    }
    return there;
  };
  private reload(): Promise<void> {
    const version = ++this.version;
    this.latest = this.load(version);
    return this.latest;
  }
  private async load(version: number): Promise<void> {
    const { sim, owner } = this;
    await owner.ready();
    const density = this.wanted;
    const old = () => owner.disposed() || version !== this.version || density !== this.wanted;
    const next = old() ? undefined : await (sim.moving ? this.bakeMoving(density) : this.bake());
    if (next && !old()) {
      next.use();
      this.shows++;
      this.density = density;
      this.stale = false;
      return;
    }
    next?.drop();
    if (owner.disposed()) return;
    if (version !== this.version) return this.latest;
    // The quality went back to the maps in use. An edit of the terrain still has to show.
    if (this.stale) return this.reload();
  }
  private async bake() {
    const maps = await this.sim.load();
    return { use: () => this.owner.show(maps), drop: () => maps.dispose() };
  }
  private async bakeMoving(density: number) {
    const { sim, owner } = this;
    const moving = sim.moving as MovingLevel;
    const levels = moving.hold();
    let ground: LevelGround | undefined;
    try {
      const { bounds } = sim;
      const { options, heights } = await readGround(bounds, sim.bakeOptions(), density);
      const maps = await loadWaterMaps(bounds, options);
      const width = maps.tex.image.width;
      if (heights) ground = new LevelGround(heights, width, density, options.worker);
      const fields = [];
      if (ground)
        for (const level of levels) fields.push({ level, field: await ground.bake(level) });
      const keys = fields.map(({ level, field }) => levelKey(level, field, width));
      const drop = () => {
        ground?.dispose();
        for (const { texture } of keys) texture.dispose();
        maps.dispose();
        moving.release();
      };
      const use = () => {
        moving.adopt(ground, keys);
        owner.show(maps);
      };
      return { use, drop };
    } catch (error) {
      ground?.dispose();
      moving.release();
      throw error;
    }
  }
}
