import { SceneTracker } from "../core/sources.js";
import { WakeField } from "./wakeField.js";

export type { Pose } from "../core/sources.js";
export class SceneSources extends SceneTracker<WakeField> {
  constructor(res = 256, span = 64, maxSources?: number) {
    super((fallback) => new WakeField(fallback, span, res, maxSources));
  }
}
