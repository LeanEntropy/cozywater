// A water level that changes while the game runs.
//
// The depth at any level is the level minus the ground. The distance to the shore needs a bake, so
// it is baked at a few levels (keys) and blended between the two around the water. While the level
// moves the next key is baked ahead of it. All of it changes in `advance` only, so the CPU queries
// and the maps the renderers draw from it belong to the same frame.

import * as T from "three";
import type { LevelGround } from "../bake/ground.js";
import { shoreAt } from "./shoreDistance.js";
import { MAP_DEPTH_RANGE, type MapRect, WaterMapCPU } from "./waterMap.js";

/** Metres between two keys: at rest or slow, and the most in a fast flood. */
const STEP = [0.1, 0.5] as const;
const KEYS = 3;
/** Metres a second at which a level set in every frame makes up for a late bake. */
const CATCH_UP = 0.5;

/** The shore map (shoreField) at one level. */
export interface LevelKey {
  readonly level: number;
  readonly texture: T.DataTexture;
}
interface Motion {
  from: number;
  to: number;
  over: number;
  elapsed: number;
  /** Not seen by `advance` yet. */
  fresh: boolean;
  done(): void;
  fail(error: unknown): void;
}

export function levelKey(level: number, field: Uint8Array, width: number): LevelKey {
  const height = field.length / (4 * width);
  const texture = new T.DataTexture(field as Uint8Array<ArrayBuffer>, width, height, T.RGBAFormat);
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return { level, texture };
}

export class MovingLevel {
  /** The two keys around the level and the share of the higher one. */
  low: LevelKey | undefined;
  high: LevelKey | undefined;
  blend = 0;
  /** Goes up when the maps have to be drawn again. */
  revision = 0;
  /** Goes up when other keys come into use. */
  brackets = 0;
  ground: LevelGround | undefined;
  private keys: LevelKey[] = [];
  private motion: Motion | undefined;
  private arrived: LevelKey | undefined;
  /** Without a shore source the water has no ground, so it moves freely. */
  private free = false;
  private busy = false;
  /** Loads of a new ground under way. */
  private held = 0;
  private epoch = 0;
  private speed = 0;
  private wanted: number;
  /** Seconds the last bake took. */
  private latency = 0.05;

  constructor(
    public level: number,
    private readonly rect: MapRect,
  ) {
    this.wanted = level;
  }

  /** Resolves when the water is there, or when a later call takes over. */
  go(to: number, over: number) {
    this.motion?.done();
    return new Promise<void>((done, fail) => {
      this.motion = { from: this.level, to, over, elapsed: 0, fresh: true, done, fail };
    });
  }

  /** Levels to bake again for a new ground. Until `adopt` or `release` the water stays between
   * them. */
  hold() {
    this.epoch++;
    this.held++;
    this.busy = false;
    this.arrived?.texture.dispose();
    this.arrived = undefined;
    return this.keys.length ? this.keys.map((k) => k.level) : [this.level];
  }
  fail(error: unknown) {
    this.motion?.fail(error);
    this.motion = undefined;
  }
  release() {
    this.held--;
  }
  adopt(ground: LevelGround | undefined, keys: LevelKey[]) {
    this.held--;
    this.drop();
    this.ground = ground;
    this.keys = keys;
    this.free = !ground;
    this.place();
  }

  advance(dt: number) {
    const key = this.arrived;
    if (key) this.insert(key);
    const m = this.motion;
    if (!m || !(this.free || this.keys.length)) {
      this.speed = 0;
      if (key) this.place();
      return;
    }
    const share = m.over > 0 ? Math.min(1, (m.elapsed + dt) / m.over) : 1;
    const want = share < 1 ? m.from + (m.to - m.from) * share : m.to;
    const heading = m.over > 0 ? m.to - m.from : want - this.wanted;
    if (m.over > 0) this.speed = Math.abs(heading) / m.over;
    else if (dt > 0) this.speed += (Math.abs(heading) / dt - this.speed) * Math.min(1, dt / 0.2);
    const before = this.level;
    // Calls in every frame that had to wait: follow without a leap.
    const late = m.fresh && m.over === 0 && before !== this.wanted;
    m.fresh = false;
    this.wanted = want;
    this.level = this.free ? want : this.reach(want);
    const pace = Math.max(CATCH_UP, 3 * this.speed) * dt;
    if (late && Math.abs(want - before) <= STEP[1])
      this.level = Math.min(before + pace, Math.max(before - pace, this.level));
    // The clock waits with the water for a bake.
    if (this.level === want) m.elapsed += dt;
    if (!this.free) this.ahead(want, Math.sign(heading), m);
    if (key || this.level !== before) this.place();
    if (this.level === m.to) {
      this.motion = undefined;
      m.done();
    }
  }

  /** The nearest level the keys cover. A jump past them waits for its own key. */
  private reach(want: number) {
    const [low, high] = this.range();
    const near = Math.min(high, Math.max(low, want));
    return Math.abs(want - near) <= this.step() ? near : this.level;
  }
  private range(): [number, number] {
    return [this.keys[0]?.level ?? this.level, this.keys.at(-1)?.level ?? this.level];
  }
  private step() {
    return Math.min(STEP[1], Math.max(STEP[0], this.speed * this.latency * 4));
  }
  /** Bakes the next key before the water gets there. */
  private ahead(want: number, heading: number, { to, over }: Motion) {
    if (this.busy || this.held) return;
    const [low, high] = this.range();
    const step = this.step();
    const past = want > high ? want - high : Math.min(0, want - low);
    if (Math.abs(past) > step) {
      void this.bake(want);
      return;
    }
    const way = Math.sign(past) || heading;
    if (!way) return;
    const end = way > 0 ? high : low;
    // A move with a known end needs no key behind it, and the last one lies right on it.
    if (over > 0 && (to - end) * way <= 0) return;
    if ((end - this.level) * way > Math.max(step / 2, this.speed * this.latency * 2)) return;
    const next = end + way * step;
    void this.bake(over > 0 && (next - to) * way > -STEP[0] / 4 ? to : next);
  }
  private async bake(level: number) {
    const { ground, epoch } = this;
    if (!ground) return;
    this.busy = true;
    const start = performance.now();
    try {
      const field = await ground.bake(level);
      if (epoch !== this.epoch) return;
      this.arrived = levelKey(level, field, ground.width);
      this.latency += ((performance.now() - start) / 1000 - this.latency) * 0.5;
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.fail(error);
    }
    this.busy = false;
  }
  private insert(key: LevelKey) {
    this.arrived = undefined;
    const [low, high] = this.range();
    if (key.level > high + STEP[1] || key.level < low - STEP[1]) {
      // Too far to blend: the water jumps.
      this.keys.splice(0).forEach((k) => {
        k.texture.dispose();
      });
      this.level = key.level;
    }
    this.keys.push(key);
    this.keys.sort((a, b) => a.level - b.level);
    const far = (k?: LevelKey) => (k ? Math.abs(k.level - this.level) : 0);
    while (this.keys.length > KEYS) {
      const last = far(this.keys[0]) > far(this.keys.at(-1)) ? this.keys.shift() : this.keys.pop();
      last?.texture.dispose();
    }
  }
  private place() {
    const after = this.keys.findIndex((k) => k.level > this.level);
    const i = after < 0 ? this.keys.length - 1 : Math.max(0, after - 1);
    if (this.low !== this.keys[i]) this.brackets++;
    this.low = this.keys[i];
    this.high = this.keys[after < 0 ? i : after];
    const span = (this.high?.level ?? 0) - (this.low?.level ?? 0);
    this.blend = span > 0 ? (this.level - (this.low?.level ?? 0)) / span : 0;
    this.revision++;
  }

  /** The shore map between the keys, decoded like shoreAt. `undefined` without a ground. */
  shoreAt(x: number, z: number, channel: number) {
    const { low, high, blend, rect } = this;
    if (!low || !high) return;
    const { data, width } = low.texture.image;
    const read = (field: unknown) =>
      shoreAt(field as Uint8Array, width, x - rect.x0, z - rect.z0, rect.sizeX / width, 4, channel);
    const at = read(data);
    return blend > 0 ? at + (read(high.texture.image.data) - at) * blend : at;
  }

  private drop() {
    this.ground?.dispose();
    this.ground = undefined;
    for (const key of this.keys.splice(0)) key.texture.dispose();
  }
  dispose() {
    this.epoch++;
    this.arrived?.texture.dispose();
    this.arrived = undefined;
    this.motion?.done();
    this.motion = undefined;
    this.drop();
  }
}

/** The CPU map with the depth of the moving level. Same ground and same filter as the live map. */
export class LiveMapCPU extends WaterMapCPU {
  constructor(
    map: WaterMapCPU,
    private readonly moving: MovingLevel,
  ) {
    super(map.data, map.res, map.rect, map.defaultDepth, map.rows);
  }
  override raw(x: number, z: number, out: [number, number, number, number]) {
    super.raw(x, z, out);
    const bed = this.moving.ground?.bed;
    const { rect, res, rows } = this;
    const u = ((x - rect.x0) / rect.sizeX) * res - 0.5,
      v = ((z - rect.z0) / rect.sizeZ) * rows - 0.5;
    if (!bed || u < -0.5 || v < -0.5 || u > res - 0.5 || v > rows - 0.5) return out;
    const i = Math.floor(u),
      j = Math.floor(v);
    const read = (a: number, b: number) => {
      const at = Math.min(rows - 1, Math.max(0, b)) * res + Math.min(res - 1, Math.max(0, a));
      return Math.min(1, Math.max(0, ((bed[at] ?? 0) + this.moving.level) / MAP_DEPTH_RANGE));
    };
    const row = (b: number) => read(i, b) + (read(i + 1, b) - read(i, b)) * (u - i);
    out[0] = row(j) + (row(j + 1) - row(j)) * (v - j);
    return out;
  }
}
