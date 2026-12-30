// Boats for the tests of the foam fleet.
import assert from "node:assert/strict";
import { FoamSheet } from "../src/core/foamGeometry.ts";
import { FOAM_CORNERS } from "../src/core/foamTrail.ts";
import { SourceTracker } from "../src/core/sources.ts";
import { WakeState } from "../src/core/wakeState.ts";

export const STEP = 1 / 60;
export const FADE = STEP / 0.25;
export const still = () => ({ x: 0, z: 0 });

/** Boats that run straight along +x unless told otherwise. */
export function harbour({ maxSources = 8, flow = still } = {}) {
  const water = new SourceTracker((fallback) => new WakeState(fallback, 64, maxSources));
  const { field } = water;
  const boats = [];
  const eye = { x: 0, z: 0, t: 0 };
  function add(id, x, z, more = {}, speed = 6) {
    const at = { x, z, vx: speed, vz: 0, hidden: false };
    const pose = () => (at.hidden ? undefined : { ...at, yaw: Math.atan2(at.vx, at.vz) });
    const config = { id, footprint: "box", radius: 0.72, halfLength: 1.9, foamTrail: true, pose };
    at.handle = water.addWakeSource({ ...config, ...more });
    boats.push(at);
    return at;
  }
  function run(seconds, each = () => {}) {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      for (const b of boats) {
        b.x += b.vx * STEP;
        b.z += b.vz * STEP;
      }
      eye.t += STEP;
      water.update(eye.x, eye.z, eye.t, flow);
      each(i);
    }
  }
  return { water, field, eye, add, run };
}
export const inside = (field) =>
  field.foam.shown.flatMap((b) => (b.inside && b.ribbons.rows > 1 ? [b.id] : [])).sort();
export const slots = (field) => field.drawn.map((d) => d.id).sort();
export const share = (field, id) => field.foam.shown.find((b) => b.id === id)?.ribbons.share;
/** Share of the straight wave each source shows. */
export const straight = (field) =>
  Object.fromEntries(field.drawn.map(({ id }, i) => [id, field.inputs.shape.value[i].w]));
/** The window that the renderers use, with every vertex of the drawn trails inside. */
export function covered(field) {
  const sheet = new FoamSheet(field.foam);
  if (!sheet.refresh()) return 0;
  const [x, z, size] = sheet.window.toArray();
  for (const { ribbons } of field.foam.shown) {
    if (!ribbons.share || ribbons.rows < 2) continue;
    for (let i = 0; i < ribbons.rows * FOAM_CORNERS; i++) {
      const [px, pz] = ribbons.place.subarray(4 * i);
      assert(Math.max(Math.abs(px - x), Math.abs(pz - z)) < size / 2, "Expected the whole trail");
    }
  }
  return size;
}
