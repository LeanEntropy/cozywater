import { FoamRibbons } from "./foamTrail.js";
import type { PathRecorder } from "./pathRecorder.js";
import type { WakeSource } from "./wakeState.js";

// The foam trails of up to four boats share one map (core/foamGeometry.ts). This file decides whose
// trails are in it, how large a square it shows, and which boat has the wave that bends with its path.

/** Wake sources that can have a foam trail at the same time. */
export const MAX_FOAM_BOATS = 4;
/** Texels along a side of the map: for one boat, and for several. */
const TEXELS = { one: 1024, several: 2048 } as const;
/** Largest window (m) round several boats, for one that joins and for one already in it. */
const SPAN = { join: 56, stay: 64 } as const;
/** A boat in the map counts as this much nearer, so two at like distances do not take turns. */
const NEARER = 0.8;

/** A wake source and how far it has faded in, 0 to 1. */
export interface Slot {
  s: WakeSource;
  w: number;
}
/** left, right, top and bottom (m) */
type Bounds = readonly [number, number, number, number];
interface Boat {
  ribbons: FoamRibbons;
  /** It has a place in the map. Without one its foam fades out. */
  inside: boolean;
  /** It had a trail at the last step. */
  laid: boolean;
  distance: number;
}

const join = (a: Bounds, b: Bounds): Bounds => [
  Math.min(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.max(a[3], b[3]),
];
/** Side (m) of the square window, in steps, so the texels keep their size most of the time. */
const span = ([left, right, top, bottom]: Bounds) =>
  8 * Math.ceil((Math.max(right - left, bottom - top) + 1) / 8);

export class FoamFleet {
  /** One set per boat. Those not in use have no rows. */
  readonly ribbons: readonly FoamRibbons[] = Array.from(
    { length: MAX_FOAM_BOATS },
    () => new FoamRibbons(),
  );
  /** centre x, centre z and size (m) of a square round all ribbons that show. Size 0: none */
  readonly frame: [number, number, number] = [0, 0, 0];
  /** The boat with the wave that bends with its path. */
  main: string | undefined;
  /** How far that wave has taken over from the boat's straight one, 0 to 1. */
  lead = 1;
  /** Ids in the order they were added, and whether they asked for a reserved slot. */
  private readonly registered = new Map<string, boolean>();
  /** Those with a wake slot at the last step. */
  private boats = new Map<string, Boat>();

  get size() {
    return this.registered.size;
  }
  get texels() {
    return this.size > 1 ? TEXELS.several : TEXELS.one;
  }
  /** Rows of all trails. */
  get rows() {
    return this.ribbons.reduce((sum, r) => sum + r.rows, 0);
  }
  /** The boats with a wake slot and how much of their foam is in the map (tests, telemetry). */
  get shown() {
    return [...this.boats].map(([id, { ribbons, inside }]) => ({ id, inside, ribbons }));
  }
  add(id: string, reserved: boolean) {
    this.registered.set(id, reserved);
  }
  /** The trail stays until the next step, so a source can be replaced under its own id. */
  remove(id: string) {
    this.registered.delete(id);
  }
  has({ id, foamTrail }: WakeSource) {
    return !!id && !!foamTrail && this.registered.has(id);
  }

  /** The main boat among these: the same as before, else the first one added with `reserved`, else
   * the first one added. */
  choose(sources: readonly WakeSource[]): string | undefined {
    const ids = new Set(sources.filter((s) => this.has(s)).map((s) => s.id));
    if (this.main && ids.has(this.main)) return this.main;
    const list = [...this.registered].filter(([id]) => ids.has(id));
    return (list.find(([, reserved]) => reserved) ?? list[0])?.[0];
  }

  /** Settles the main boat among those with a slot. Returns its place there, or -1. `fade` is the
   * part of a fade that passes in this step. */
  steer(slots: readonly Slot[], fade: number): number {
    const main = this.choose(slots.map((e) => e.s));
    if (main === this.main) this.lead = Math.min(1, this.lead + fade);
    // A boat that is already under way swaps its straight wave for the bending one.
    else this.lead = main && this.boats.has(main) ? 0 : 1;
    this.main = main;
    return main ? slots.findIndex((e) => e.s.id === main) : -1;
  }

  /** Lay the trails of all boats with a slot. x and z are the point the wakes are seen from. */
  lay(
    slots: readonly Slot[],
    paths: ReadonlyMap<string, PathRecorder>,
    fade: number,
    clock: number,
    x: number,
    z: number,
  ): void {
    const before = this.boats;
    const held = slots.filter((e) => this.has(e.s));
    const kept = new Set(held.map((e) => before.get(e.s.id ?? "")?.ribbons));
    const free = this.ribbons.filter((r) => !kept.has(r));
    for (const ribbons of free) ribbons.clear();
    this.boats = new Map();
    for (const { s, w } of held) {
      const { id = "", foamTrail } = s;
      const old = before.get(id);
      const ribbons = old?.ribbons ?? free.shift();
      const path = paths.get(id)?.path;
      if (!ribbons || !path || !foamTrail) continue;
      const laid = ribbons.rows > 1;
      ribbons.lay(path, clock, {
        halfWidth: s.halfWidth,
        halfLength: s.halfLength,
        bowX: s.bowX ?? s.dirX,
        bowZ: s.bowZ ?? s.dirZ,
        round: s.footprint === "circle",
        strength: s.strength * w,
        trail: foamTrail,
      });
      const distance = Math.hypot(s.x - x, s.z - z);
      this.boats.set(id, { ribbons, inside: old?.inside ?? false, laid, distance });
    }
    this.share(fade);
  }

  /** The nearest boat always has a place in the map. Each further one gets it if it still fits. */
  private share(fade: number) {
    const boats = [...this.boats.values()].filter((b) => b.ribbons.rows > 1);
    const rank = (b: Boat) => b.distance * (b.inside ? NEARER : 1);
    boats.sort((a, b) => rank(a) - rank(b));
    let within: Bounds | undefined;
    // A single long trail can need a larger window than several boats are allowed.
    let own = 0;
    for (const boat of boats) {
      const { ribbons, inside, laid } = boat;
      const all: Bounds = within ? join(within, ribbons.bounds) : ribbons.bounds;
      const fits = !within || span(all) <= Math.max(inside ? SPAN.stay : SPAN.join, own);
      if (!within) own = span(all);
      if (fits) within = all;
      boat.inside = fits;
      // A trail that only begins has nothing to fade in.
      const share = laid ? ribbons.share + (fits ? fade : -fade) : Number(fits);
      ribbons.fade(Math.max(0, Math.min(1, share)));
    }
    // The window covers a trail until it has faded out, so it is never cut off.
    const [first, ...others] = boats
      .filter((b) => b.ribbons.share > 0)
      .map((b): Bounds => b.ribbons.bounds);
    this.frame[2] = 0;
    if (!first) return;
    const all = others.reduce(join, first);
    this.frame[0] = (all[0] + all[1]) / 2;
    this.frame[1] = (all[2] + all[3]) / 2;
    this.frame[2] = span(all);
  }
}
