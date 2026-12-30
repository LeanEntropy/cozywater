import { MathUtils } from "three";
import type { TrailPoint } from "./pathRecorder.js";

// Foam trail of a fast boat (addWakeSource `foamTrail`): two ribbons of white water, one from each
// side of the hull, with open water between them.
//
// Each begins as a thin line at the bow, follows the waterline of the hull and widens towards the
// stern. From there on they are strips of triangles along the path the wake recorded, so a turn
// cannot break them. The
// water at a place left the side of the hull there and has drifted out a little since. Each row of
// the strip knows how fast the boat went when it passed: no speed, no foam. The shader
// (shaders/foamTrail.glsl.ts) draws the streaks into a map that the surface reads.

/** Rows from the bow to the middle of the hull. */
const BOW_ROWS = 14;
/** Rows of a strip, newest first: the bow and the longest path the wake records, 47 pieces of 8. */
export const FOAM_ROWS = BOW_ROWS + 376;
/** Corners of a row: across the left ribbon, across the right one, and the water between them. */
export const FOAM_CORNERS = 6;
/** The foam follows the speed with this delay (s, to 1/e). */
const PACE_S = 0.35;
/** Longest piece of a strip (m) and largest bend in it (radians). */
const PIECE = [0.45, 0.1] as const;
/** The ribbons drift apart: metres per metre the boat has gone on, and per second. */
const DRIFT = [0.115, 0.13] as const;
/** Bends are evened out this far (m) both ways, so the ribbons ease into a turn. */
const EVEN = 2.5;
/** Half the width of a ribbon as a share of the hull's: fresh, and what age adds. */
const WIDTH = [0.72, 0.3] as const;
/** The same for the line along the hull: at the bow, and what it gains up to the middle. */
const LINE = [0.05, 0.19] as const;

/** What a wake source can set about its foam trail. Every field is optional. */
export interface FoamTrailOptions {
  /** How white the foam gets, 0 to 1. Multiplies the wake source's own strength. Default 1. */
  strength?: number;
  /** Speed through the water (m/s) at which the foam begins to show. Slower boats leave none.
   * Default 1.8. */
  startSpeed?: number;
  /** Speed (m/s) from which the foam has its full strength. Must be above `startSpeed`.
   * Default 4.4. */
  fullSpeed?: number;
  /** Seconds until the foam is gone, 0.5 to 8. It breaks up over the same share of its life, and
   * the trail gets longer with it. Default 2.25. */
  lifetime?: number;
}
export type FoamTrail = Required<FoamTrailOptions>;

const DEFAULTS: FoamTrail = { strength: 1, startSpeed: 1.8, fullSpeed: 4.4, lifetime: 2.25 };

/** Fills in the defaults. Throws on values the trail cannot show. */
export function resolveFoamTrail(input: true | FoamTrailOptions): FoamTrail {
  const o: FoamTrail = { ...DEFAULTS };
  if (input !== true)
    for (const key of ["strength", "startSpeed", "fullSpeed", "lifetime"] as const)
      o[key] = input[key] ?? o[key];
  if (!(o.strength >= 0 && o.strength <= 1)) throw Error("Foam trail strength must be 0 to 1");
  if (!(o.startSpeed >= 0 && o.fullSpeed > o.startSpeed && Number.isFinite(o.fullSpeed)))
    throw Error("Foam trail needs 0 <= startSpeed < fullSpeed");
  if (!(o.lifetime >= 0.5 && o.lifetime <= 8))
    throw Error("Foam trail lifetime must be 0.5 to 8 s");
  return o;
}

export interface FoamHull {
  halfWidth: number;
  halfLength: number;
  /** unit direction the bow points in */
  bowX: number;
  bowZ: number;
  /** drawn as an ellipse, not with a pointed bow */
  round: boolean;
  /** of the wake source */
  strength: number;
  trail: FoamTrail;
}

/** What the ribbons need to know about each point of the path. */
export interface Travel {
  /** metres travelled up to here, and radians turned */
  way: number;
  turned: number;
  /** speed that follows the hull's with a short delay, so foam never appears or ends at once */
  pace: number;
}
type Pose = Pick<TrailPoint, "x" | "z" | "dx" | "dz" | "speed">;
export function travelled(old: TrailPoint | undefined, at: Pose, dt: number): Travel {
  if (!old) return { way: 0, turned: 0, pace: 0 };
  return {
    way: old.way + Math.hypot(at.x - old.x, at.z - old.z),
    turned:
      old.turned + Math.atan2(old.dx * at.dz - old.dz * at.dx, old.dx * at.dx + old.dz * at.dz),
    pace: at.speed + (old.pace - at.speed) * Math.exp(-dt / PACE_S),
  };
}

/** Radians the boat had turned at a distance along its path. */
function turnedAt(path: readonly TrailPoint[], way: number) {
  const i = path.findIndex((p) => p.way <= way);
  const a = path[i - 1],
    b = path[i] ?? path.at(-1);
  if (!a || !b || i < 0) return b?.turned ?? 0;
  return b.turned + ((a.turned - b.turned) * (way - b.way)) / (a.way - b.way);
}

/** Half the width of the hull at the waterline as a share of its widest, from the stern (-1) to the
 * bow (1). A footprint has no bow shape, so this is the outline of a common pointed boat. */
export function waterline(at: number, round: boolean) {
  if (round) return Math.sqrt(Math.max(0, 1 - at * at));
  return 0.94 * (1 - Math.max(0, (at + 0.4) / 1.4) ** 2.6);
}

interface Row {
  x: number;
  z: number;
  dx: number;
  dz: number;
  age: number;
  way: number;
  /** metres behind the middle of the hull, negative towards the bow */
  behind: number;
  turned: number;
  bend: number;
  force: number;
}

/** The ribbons as vertex data. Part is 0 or 1 for a ribbon and 2 for the water between them. */
export class FoamRibbons {
  /** x, z, across (-1..1), way (m) */
  readonly place = new Float32Array(FOAM_ROWS * FOAM_CORNERS * 4);
  /** foam, age (0..1, or from 0 to -1 at the bow), part, half the width (m) */
  readonly look = new Float32Array(FOAM_ROWS * FOAM_CORNERS * 4);
  /** rows in use */
  rows = 0;
  /** left, right, top and bottom (m) */
  readonly bounds: [number, number, number, number] = [0, 0, 0, 0];
  /** How much of the foam shows, 0 to 1. */
  share = 1;

  lay(path: readonly TrailPoint[], clock: number, hull: FoamHull): void {
    this.rows = 0;
    const { startSpeed, fullSpeed } = hull.trail;
    const strength = hull.strength * hull.trail.strength;
    const gone = path[0]?.way ?? 0;
    const oldest = clock - (path.at(-1)?.t ?? clock);
    const live = path[0];
    if (!live || path.length < 2) return;
    // Water piles up at the bow only while the boat goes that way, not in reverse or sideways.
    const ahead = MathUtils.smoothstep(live.dx * hull.bowX + live.dz * hull.bowZ, 0.5, 0.9);
    const push = MathUtils.smoothstep(live.pace, startSpeed, fullSpeed) * ahead * strength;
    for (let i = 0; i < BOW_ROWS && push > 0; i++) {
      // Closer together at the bow, where the outline bends most.
      const at = hull.halfLength * (1 - (i / BOW_ROWS) ** 1.5);
      const { x, z, dx, dz, turned } = live;
      const row = { x, z, dx, dz, age: 0, way: gone + at, behind: -at, turned, bend: 0 };
      this.row({ ...row, force: push }, live, ahead, hull);
    }
    path.forEach((a, i) => {
      const b = path[i + 1];
      if (!b) return;
      const add = (x: number, z: number, dx: number, dz: number, h: number, share: number) => {
        const age = clock - (b.t + (a.t - b.t) * h);
        // A trail that is cut short by its number of points still ends softly.
        const end = MathUtils.smoothstep(oldest - age, 0, 0.8);
        const pace = b.pace + (a.pace - b.pace) * h;
        const force = MathUtils.smoothstep(pace, startSpeed, fullSpeed) * share * end * strength;
        const way = b.way + (a.way - b.way) * h;
        const bend = (turnedAt(path, way + EVEN) - turnedAt(path, way - EVEN)) / (2 * EVEN);
        const turned = b.turned + (a.turned - b.turned) * h;
        const row = { x, z, dx, dz, age, way, behind: gone - way, turned, bend, force };
        this.row(row, live, ahead, hull);
      };
      if (a.cusp && b.cusp) {
        // One leg ends and another begins. Nothing is drawn between the two.
        add(a.x, a.z, a.dx, a.dz, 1, 0);
        add(b.x, b.z, b.dx, b.dz, 0, 0);
        return;
      }
      const length = Math.hypot(a.x - b.x, a.z - b.z);
      const turn = Math.atan2(b.dx * a.dz - b.dz * a.dx, b.dx * a.dx + b.dz * a.dz);
      const steps = Math.min(8, Math.ceil(Math.max(length / PIECE[0], Math.abs(turn) / PIECE[1])));
      for (let k = 0; k < steps; k++) {
        // A smooth curve from b to a that leaves and arrives along the headings.
        const h = 1 - k / steps;
        const toA = h * h * (3 - 2 * h),
          leave = h * (1 - h) * (1 - h) * length,
          arrive = -h * h * (1 - h) * length;
        const cos = Math.cos(turn * h),
          sin = Math.sin(turn * h);
        add(
          b.x + (a.x - b.x) * toA + leave * b.dx + arrive * a.dx,
          b.z + (a.z - b.z) * toA + leave * b.dz + arrive * a.dz,
          b.dx * cos - b.dz * sin,
          b.dz * cos + b.dx * sin,
          h,
          1,
        );
      }
    });
    this.measure();
  }

  clear() {
    this.rows = 0;
  }

  /** Call it once after lay(). */
  fade(share: number) {
    this.share = share;
    if (share === 1) return;
    for (let i = 0; i < 4 * this.rows * FOAM_CORNERS; i += 4)
      this.look[i] = (this.look[i] ?? 0) * share;
  }

  private measure() {
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < this.rows * FOAM_CORNERS; i++) {
      const x = this.place[4 * i] ?? 0,
        z = this.place[4 * i + 1] ?? 0;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, z);
      bottom = Math.max(bottom, z);
    }
    Object.assign(this.bounds, [left, right, top, bottom]);
  }

  private row(row: Row, live: TrailPoint, ahead: number, hull: FoamHull) {
    const { x, z, dx, dz, age, way, behind, turned, bend, force } = row;
    if (this.rows >= FOAM_ROWS || age > hull.trail.lifetime) return;
    const { halfWidth, halfLength, bowX, bowZ, round } = hull;
    const old = age / hull.trail.lifetime;
    // Foam builds up along the hull before it is left behind.
    const fresh = MathUtils.smoothstep(age, 0, 0.2);
    const drift = DRIFT[0] * Math.max(0, behind) + DRIFT[1] * age;
    const free = halfWidth * (WIDTH[0] * (0.3 + 0.7 * fresh) + WIDTH[1] * old);
    // Alongside the hull a thin line grows into the ribbon. It has done so a piece before the stern.
    const stern = Math.max(halfLength - PIECE[0], halfLength / 2);
    const left = Math.max(1 - ahead, MathUtils.smoothstep(behind, -0.35 * halfLength, stern));
    const line = halfWidth * (LINE[0] + LINE[1] * Math.min(1, 1 + behind / halfLength));
    const edge = halfWidth * waterline(Math.max(-1, -behind / halfLength), round) + 0.4 * line;
    const half = MathUtils.lerp(line, free, left);
    // The line is white already, so the build-up only counts where the ribbon is on its own.
    const amount = force * MathUtils.lerp(1, fresh, left ** 4);
    let at = this.rows * FOAM_CORNERS;
    const corner = (side: number, across: number, along: number, part: number, wide = half) => {
      // Fixed to the hull at first, then to the path.
      const px = MathUtils.lerp(live.x - bowX * behind - bowZ * side, x - dz * side, left),
        pz = MathUtils.lerp(live.z - bowZ * behind + bowX * side, z + dx * side, left);
      this.place.set([px, pz, across, along], 4 * at);
      const churn = behind < 0 ? 0 : force;
      this.look.set(
        [part < 2 ? amount : churn, old + Math.min(0, behind / halfLength), part, wide],
        4 * at,
      );
      at++;
    };
    const middle = [-1, 1].map((side, part) => {
      // Inside a tight bend there is no room to drift: the ribbon would fold into a corner.
      const room = 1 / (1 + 3 * Math.max(0, side * bend));
      const out = side * MathUtils.lerp(edge, 0.98 * halfWidth + drift * room, left);
      // The inside of a bend is also shorter than the path, and the outside longer.
      const along = way - side * halfWidth * turned;
      corner(out - half, -1, along, part);
      corner(out + half, 1, along, part);
      return out;
    });
    const [port = 0, starboard = 0] = middle;
    corner(port, -1, way, 2, (starboard - port) / 2);
    corner(starboard, 1, way, 2, (starboard - port) / 2);
    this.rows++;
  }
}
