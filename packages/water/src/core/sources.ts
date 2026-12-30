import * as T from "three";
import { MAX_FOAM_BOATS } from "./foamFleet.js";
import { type FoamTrail, type FoamTrailOptions, resolveFoamTrail } from "./foamTrail.js";
import type { WakeSource, WakeState } from "./wakeState.js";

export interface Pose {
  x: number;
  z: number;
  /** World height in metres. Supply on consecutive box poses to emit rings from bobbing. */
  y?: number;
  yaw?: number;
  vx?: number;
  vz?: number;
  strength?: number;
}
export interface Source {
  id?: string;
  object?: T.Object3D;
  pose?: () => Pose | undefined;
  footprint?: "circle" | "box" | T.Texture;
  span?: number;
  radius?: number;
  halfLength?: number;
  strength?: number;
  reserved?: boolean;
  /** Two ribbons of white foam along a fast boat, one on each side from the bow on, and churned
   * water behind the engine. `true` uses the defaults of {@link FoamTrailOptions}. Up to four
   * sources can have it. A fifth one throws. The first one added with `reserved: true`, or else the
   * first one added, is the main boat: it keeps a reserved slot, and its waves bend with its path.
   * Default false. */
  foamTrail?: boolean | FoamTrailOptions;
}
/** A boat with a foam trail that moves faster than this (m/s) has been teleported. */
const FASTEST = 40;
type Flow = (x: number, z: number) => { x: number; z: number };
export class SourceTracker<Field extends WakeState> {
  readonly field: Field;
  private readonly entries = new Map<
    string,
    {
      config: Source;
      foam?: FoamTrail | undefined;
      last?: Pose | undefined;
      waves?: T.Vector4[] | undefined;
    }
  >();
  private serial = 0;
  private time: number | undefined;
  private hull: string | undefined;
  private fallback = new T.DataTexture(new Uint8Array([255]), 1, 1, T.RedFormat);
  constructor(create: (fallback: T.Texture) => Field) {
    this.fallback.needsUpdate = true;
    this.field = create(this.fallback);
  }
  addWakeSource(config: Source) {
    const id = config.id ?? `source-${++this.serial}`;
    if (!config.pose && !config.object) throw Error("Wake source needs an object or pose");
    if (this.entries.has(id)) throw Error("Duplicate wake source");
    const foam = config.foamTrail
      ? resolveFoamTrail(config.foamTrail === true ? true : config.foamTrail)
      : undefined;
    if (foam && (this.field.foam?.size ?? 0) >= MAX_FOAM_BOATS)
      throw Error(`At most ${MAX_FOAM_BOATS} wake sources can have a foam trail`);
    if (config.footprint instanceof T.Texture) {
      if (this.hull || !config.span || config.span <= 0)
        throw Error("One textured hull with a positive span is supported");
      this.hull = id;
      this.field.setFootprint(config.footprint);
    }
    const entry = { config, foam };
    this.entries.set(id, entry);
    if (foam) this.field.addFoam(id, !!config.reserved);
    this.time = undefined;
    return {
      remove: () => {
        if (this.entries.get(id) !== entry) return;
        this.entries.delete(id);
        if (foam) this.field.removeFoam(id);
        if (this.hull === id) {
          this.hull = undefined;
          this.field.setFootprint(this.fallback);
          this.field.clearTrail();
        }
        this.time = undefined;
      },
    };
  }
  update(x: number, z: number, t: number, flow: Flow) {
    const dt = t - (this.time ?? t);
    const tracked = this.hull ? this.entries.get(this.hull) : undefined;
    const prev = tracked?.last;
    // Metres per second a textured hull can do before a step counts as a teleport.
    const fastest = tracked?.foam ? FASTEST : 12;
    const jump =
      dt < 0 ||
      dt > 0.5 ||
      !!(prev && Math.hypot(x - prev.x, z - prev.z) > Math.max(0.001, dt * fastest));
    if (
      !jump &&
      dt === 0 &&
      this.time !== undefined &&
      prev &&
      this.hull &&
      this.entries.get(this.hull)?.config.pose?.()?.yaw === prev.yaw
    )
      return;
    if (jump) this.field.clearTrail();
    const step = jump ? 0 : dt;
    const drift = flow(prev?.x ?? x, prev?.z ?? z);
    this.field.advect(drift.x * step, drift.z * step);
    this.field.pose.w = 0;
    const sources: WakeSource[] = [];
    for (const [id, entry] of this.entries) {
      const c = entry.config;
      const obj = c.object;
      const p: Pose | undefined = obj
        ? {
            ...obj.getWorldPosition(new T.Vector3()),
            // getWorldPosition refreshes the matrix. Project local +Z onto the water.
            yaw: Math.atan2(obj.matrixWorld.elements[8], obj.matrixWorld.elements[10]),
          }
        : c.pose?.();
      if (!p) {
        entry.last = undefined;
        entry.waves = undefined;
        continue;
      }
      const old = entry.last;
      const hull = id === this.hull;
      const current = hull ? drift : flow(p.x, p.z);
      // A measured speed cannot tell a teleport from a very fast boat, so the step decides.
      const measured = p.vx === undefined || p.vz === undefined;
      const jumped =
        !!entry.foam &&
        measured &&
        step > 0 &&
        !!old &&
        Math.hypot(p.x - old.x, p.z - old.z) > 1 + FASTEST * step;
      const from = step && !jumped ? old : undefined;
      const vx =
        p.vx !== undefined ? p.vx - current.x : from ? (p.x - from.x) / step - current.x : 0;
      const vz =
        p.vz !== undefined ? p.vz - current.z : from ? (p.z - from.z) / step - current.z : 0;
      const speed = Math.hypot(vx, vz),
        yaw = p.yaw ?? 0,
        cos = Math.cos(yaw),
        sin = Math.sin(yaw);
      if (hull)
        this.field.pose.set(cos, sin, step && old ? (yaw - (old.yaw ?? 0)) / step : 0, c.span ?? 0);
      if (entry.foam) this.field.drift(id, current.x * step, current.z * step);
      const moving = speed > (hull ? 0.001 : 0);
      const r = c.radius ?? 0.5;
      // Emit at the water the box actually displaced. Older rings drift with
      // the current and keep expanding after the object stops or changes course.
      if (c.footprint === "box") {
        entry.waves ??= [];
        const waves = entry.waves;
        if (jump || (old && Math.hypot(p.x - old.x, p.z - old.z) > 1 + 12 * step)) waves.length = 0;
        else if (step && old) {
          for (const w of waves) {
            w.x += current.x * step;
            w.y += current.z * step;
            w.z += step;
          }
          while ((waves.at(-1)?.z ?? 0) >= 1.6) waves.pop();
          // A mooring swing should barely register. Reserve full power for travel
          // or an abrupt plunge, and ignore missing height samples.
          const heave = p.y === undefined || old.y === undefined ? 0 : Math.abs(p.y - old.y) / step;
          const power = Math.min(1, Math.hypot(heave * 1.25, speed * 0.38));
          if (power > 0.035 && (waves[0]?.z ?? 1) >= 0.8) {
            waves.unshift(new T.Vector4(p.x, p.z, 0, power));
          }
        }
      }
      sources.push({
        ...(entry.waves ? { waves: entry.waves } : {}),
        id,
        x: p.x,
        z: p.z,
        speed,
        ...(c.footprint === "box" && p.yaw !== undefined ? { yaw } : {}),
        dirX: moving ? vx / speed : hull ? -sin : 0,
        dirZ: moving ? vz / speed : hull ? -cos : 1,
        strength: p.strength ?? c.strength ?? 1,
        reserved: hull || !!c.reserved,
        ...(jumped ? { jumped } : {}),
        ...(entry.foam
          ? { foamTrail: entry.foam, ...(p.yaw !== undefined ? { bowX: sin, bowZ: cos } : {}) }
          : {}),
        halfWidth: r,
        halfLength: c.halfLength ?? r,
        footprint: hull ? "texture" : c.footprint === "box" ? "box" : "circle",
      });
      entry.last = { ...p };
    }
    this.field.setSources(sources, step || Infinity, x, z);
    this.time = t;
  }
  dispose() {
    this.entries.clear();
    this.fallback.dispose();
    this.field.dispose();
  }
}
// In a standalone scene the camera may be far behind a hull. The wake
// integrator compares consecutive hull positions to detect teleports.
// Sample a pose provider only once per update, including paused frames.
export class SceneTracker<Field extends WakeState> extends SourceTracker<Field> {
  private focusPose: (() => Pose | undefined) | undefined;
  focus(camera: T.Vector3) {
    return this.focusPose?.() ?? camera;
  }
  override addWakeSource(config: Parameters<SourceTracker<Field>["addWakeSource"]>[0]) {
    if (!(config.footprint instanceof T.Texture)) return super.addWakeSource(config);
    const { object, pose, ...options } = config;
    if (!pose && !object) throw Error("Wake source needs an object or pose");
    const point = new T.Vector3(),
      forward = new T.Vector3();
    let sampled: Pose | undefined;
    const sample = () => {
      if (object) {
        object.getWorldPosition(point);
        object.getWorldDirection(forward);
        sampled = { x: point.x, z: point.z, yaw: Math.atan2(forward.x, forward.z) };
      } else sampled = pose?.();
      return sampled;
    };
    const handle = super.addWakeSource({ ...options, pose: () => sampled });
    this.focusPose = sample;
    return {
      remove: () => {
        if (this.focusPose === sample) this.focusPose = undefined;
        handle.remove();
      },
    };
  }
  override dispose() {
    this.focusPose = undefined;
    super.dispose();
  }
}
