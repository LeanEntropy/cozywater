// Carried foam: the clock, window and constants of the foam map both renderers advance.
//
// The map is a square of water and beach around the camera. R holds fresh foam, G the residue it
// leaves and BA how far the water has carried it (m), which moves the lace drawn on top. Foam is
// born on a breaking crest and at a running front only. Each frame looks up where the water came
// from, so the foam rides up the sand and back, and then lets it fade.

import type { WaterPoint } from "./interactive.js";
import type { Preset } from "./presets.js";
import { presetWaves } from "./presets.js";

/** Width of the map in metres. */
export const FOAM_WINDOW = 48;
/** Lifetimes (s, to 1/e): fresh foam, its residue on water, residue left on bare sand. */
export const FOAM_LIFE = { fresh: 0.3, residue: 1.3, stranded: 0.5 } as const;
/** Share of the collapsing fresh foam that stays as residue. */
export const FOAM_KEEP = 0.5;
/** The lace settles back to rest over this long (s) while foam shows, and faster without any. */
export const FOAM_REST = [1.6, 0.6] as const;
/** Lace tiles (m): the torn sheet and the fine bubbles inside it. */
export const LACE_TILES = [1.9, 0.83] as const;
/** The lace hangs together: its offset evens out with the water this far (m) up and down the
 * beach, this many times a second. Left alone, the uprush running into slower water squeezes the
 * lace to a third or less of its width, which shows as streaks along the waterline. */
export const FOAM_HOLD = { reach: 0.4, rate: 14, ahead: 40 } as const;

/** Longest step (s) in which a front still overlaps its own last position. */
const MAX_STEP = 0.05;
/** A longer pause than this (s) starts again from the present waves. */
const MAX_GAP = 0.25;
const MIN_STEP = 1 / 125;

/** How much of the wash the map draws, 0..1, by wave forcing. Calm lakes, ponds and rivers stay
 * at 0 and keep their quiet shoreline. */
export function foamCarry(look: Preset, time: number) {
  const t = Math.min(1, Math.max(0, (presetWaves(look, time).strength - 0.25) / 0.25));
  return t * t * (3 - 2 * t);
}

/** One pass over the map. Positions are the centres of the new and the previous window. */
export interface FoamStep extends WaterPoint {
  fromX: number;
  fromZ: number;
  dt: number;
  /** Surf cycles at the end of the step and their rate (1/s). */
  cycles: number;
  rate: number;
  /** Ignore the previous map and estimate the foam from the waves alone. */
  seed: boolean;
}

/** Steps the map once per drawn frame, so the foam never moves at another rhythm than the waves.
 * The window follows the camera by whole texels, which keeps standing foam sharp. */
export class FoamClock {
  private x = 0;
  private z = 0;
  private cycles = 0;
  private pending = 0;
  private live = false;
  constructor(readonly resolution: number) {}
  /** The next step estimates the foam afresh: after a cut, a new shore or a pause. */
  reset() {
    this.live = false;
  }
  advance(dt: number, focus: WaterPoint, cycles: number, dispatch: (s: FoamStep) => void) {
    if (!Number.isFinite(dt) || dt < 0) throw Error("Invalid foam timestep");
    this.pending += dt;
    if (this.live && this.pending < MIN_STEP) return;
    const span = this.pending;
    const turned = cycles - this.cycles;
    const seed = !this.live || span > MAX_GAP || turned < 0 || turned > 1;
    const cell = FOAM_WINDOW / this.resolution;
    const x = Math.round(focus.x / cell) * cell,
      z = Math.round(focus.z / cell) * cell;
    const steps = seed ? 1 : Math.ceil(span / MAX_STEP - 1e-6);
    const rate = span > 0 && !seed ? turned / span : 0;
    for (let i = 1; i <= steps; i++) {
      dispatch({
        x,
        z,
        fromX: i === 1 ? this.x : x,
        fromZ: i === 1 ? this.z : z,
        dt: seed ? 0 : span / steps,
        cycles: cycles - (turned * (steps - i)) / steps,
        rate,
        seed,
      });
    }
    this.x = x;
    this.z = z;
    this.cycles = cycles;
    this.pending = 0;
    this.live = true;
  }
}
