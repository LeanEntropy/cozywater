import * as T from "three";
import { type Pose, WakeSources } from "./sources.js";

// In a standalone scene the camera may be far behind a hull. The wake
// integrator compares consecutive hull positions to detect teleports.
// Sample a pose provider only once per update, including paused frames.
export class SceneSources extends WakeSources {
  private focusPose: (() => Pose | undefined) | undefined;
  focus(camera: T.Vector3) {
    return this.focusPose?.() ?? camera;
  }
  override addWakeSource(config: Parameters<WakeSources["addWakeSource"]>[0]) {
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
