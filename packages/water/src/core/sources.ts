import * as T from "three";
import type { WakeSource, WakeState } from "./wakeState.js";

export interface Pose {
  x: number;
  z: number;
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
}
type Flow = (x: number, z: number) => { x: number; z: number };
export class SourceTracker<Field extends WakeState> {
  readonly field: Field;
  private readonly entries = new Map<string, { config: Source; last?: Pose | undefined }>();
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
    if (config.footprint instanceof T.Texture) {
      if (this.hull || !config.span || config.span <= 0)
        throw Error("One textured hull with a positive span is supported");
      this.hull = id;
      this.field.setFootprint(config.footprint);
    }
    const entry = { config };
    this.entries.set(id, entry);
    this.time = undefined;
    return {
      remove: () => {
        if (this.entries.get(id) !== entry) return;
        this.entries.delete(id);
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
    const prev = this.hull ? this.entries.get(this.hull)?.last : undefined;
    const jump =
      dt < 0 ||
      dt > 0.5 ||
      !!(prev && Math.hypot(x - prev.x, z - prev.z) > Math.max(0.001, dt * 12));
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
        ? { ...obj.getWorldPosition(new T.Vector3()), yaw: obj.rotation.y }
        : c.pose?.();
      if (!p) {
        entry.last = undefined;
        continue;
      }
      const old = entry.last;
      const hull = id === this.hull;
      const current = hull ? drift : flow(p.x, p.z);
      const vx =
        p.vx !== undefined ? p.vx - current.x : step && old ? (p.x - old.x) / step - current.x : 0;
      const vz =
        p.vz !== undefined ? p.vz - current.z : step && old ? (p.z - old.z) / step - current.z : 0;
      const speed = Math.hypot(vx, vz),
        yaw = p.yaw ?? 0,
        cos = Math.cos(yaw),
        sin = Math.sin(yaw);
      if (hull)
        this.field.pose.set(cos, sin, step && old ? (yaw - (old.yaw ?? 0)) / step : 0, c.span ?? 0);
      const moving = speed > (hull ? 0.001 : 0);
      const r = c.radius ?? 0.5;
      sources.push({
        id,
        x: p.x,
        z: p.z,
        speed,
        dirX: moving ? vx / speed : hull ? -sin : 0,
        dirZ: moving ? vz / speed : hull ? -cos : 1,
        strength: p.strength ?? c.strength ?? 1,
        reserved: hull || !!c.reserved,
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
