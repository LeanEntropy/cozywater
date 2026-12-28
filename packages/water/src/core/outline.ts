import { LAP_EASE, LAP_LIFE, lapOval, lapSea } from "./lapping.js";
import type { Wall } from "./walls.js";

interface WallPlace {
  /** World position and turn. `yaw` turns local +Z towards (sin, cos), as for wake sources. */
  x?: number;
  z?: number;
  yaw?: number;
  /** How strongly the waves that reach it lap at it and leave it as rings: 0 none, 1 strongest.
   * Default 0.5. Still water stays still. */
  reflect?: number;
  /** How long each ring lives and so how far it gets, 0.1 to 1. Default 0.35: a ring fades close to
   * the object. 1 lets several rings travel out at a time. */
  ringLife?: number;
}
/** A fixed solid object with vertical sides, standing in the water. */
export type WallObstacle =
  | (WallPlace & { outline: readonly (readonly [number, number])[] })
  | (WallPlace & { halfWidth: number; halfLength: number });

/** A fixed round post or rock that waves lap at. */
export interface RoundWall {
  x: number;
  z: number;
  radius: number;
  /** Strength of the lapping and its rings, 0 to 1. */
  reflect: number;
  /** How long each ring lives and so how far it gets, 0.1 to 1. Default 1. */
  ringLife?: number;
}

const MAX_POINTS = 64;
const TOUCH = 1e-3;
type Point = [number, number];

const distance = (p: Point, a: Point, b: Point) => {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const t = ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / (ex * ex + ez * ez);
  const q = Math.min(1, Math.max(0, t));
  return Math.hypot(p[0] - a[0] - ex * q, p[1] - a[1] - ez * q);
};
const turn = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const crosses = (a: Point, b: Point, c: Point, d: Point) =>
  turn(a, b, c) > 0 !== turn(a, b, d) > 0 && turn(c, d, a) > 0 !== turn(c, d, b) > 0;

/** Drops repeated corners and corners on a straight side. */
function clean(points: Point[]) {
  let list = points;
  for (;;) {
    const n = list.length;
    const next = list.filter((p, i) => {
      const a = list[(i + n - 1) % n] as Point;
      const b = list[(i + 1) % n] as Point;
      if (Math.hypot(p[0] - a[0], p[1] - a[1]) < TOUCH) return false;
      const ahead = (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]) > 0;
      return !(ahead && distance(p, a, b) < TOUCH / 10);
    });
    // One corner per pass on a short list keeps neighbours from dropping each other.
    if (next.length === n || n < 3) return list;
    list = next.length < 3 ? next : list.filter((p) => p !== list.find((q) => !next.includes(q)));
  }
}

/** Checks a box, outline or circle and places it in the world. */
export function makeWall(input: WallObstacle | RoundWall): Wall {
  const { x = 0, z = 0, reflect = 0.5 } = input;
  const yaw = isWall(input) ? (input.yaw ?? 0) : 0;
  if (![x, z, yaw, reflect].every(Number.isFinite) || reflect < 0 || reflect > 1)
    throw Error("Invalid obstacle: reflect must be 0 to 1 and the position finite");
  const { ringLife: life = isWall(input) ? LAP_LIFE : 1 } = input;
  if (!(life >= 0.1 && life <= 1)) throw Error("Invalid obstacle: ringLife must be 0.1 to 1");
  if (!isWall(input)) {
    const { radius } = input;
    if (!(radius > 0 && radius < Infinity)) throw Error("Invalid obstacle: radius");
    const oval = { x, z, fx: 0, fz: 0, half: radius };
    const sea = lapSea(radius, reflect, true, 0, life);
    return { points: [], x, z, radius, reflect, life, oval, sea };
  }
  if ("outline" in input && ("halfWidth" in input || "halfLength" in input))
    throw Error("Invalid obstacle: give an outline or a box, not both");
  let local: Point[];
  if ("outline" in input) local = input.outline.map(([a, b]) => [a, b]);
  else {
    const { halfWidth: w, halfLength: l } = input;
    if (!(w > 0 && l > 0)) throw Error("Invalid obstacle: box sizes must be positive");
    local = [
      [-w, -l],
      [w, -l],
      [w, l],
      [-w, l],
    ];
  }
  if (!local.flat().every(Number.isFinite)) throw Error("Invalid obstacle: non-finite outline");
  if (local.length > MAX_POINTS)
    throw Error(`Invalid obstacle: more than ${MAX_POINTS} outline points`);
  local = clean(local);
  const n = local.length;
  const at = (i: number) => local[i % n] as Point;
  let area = 0;
  for (let i = 0; i < n; i++) area += (at(i)[0] * at(i + 1)[1] - at(i)[1] * at(i + 1)[0]) / 2;
  if (n < 3 || Math.abs(area) < 0.01) throw Error("Invalid obstacle: outline has no area");
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const touching = [i, i + 1].some(
        (k) => k % n !== j && k % n !== (j + 1) % n && distance(at(k), at(j), at(j + 1)) < TOUCH,
      );
      const meets = [j, j + 1].some(
        (k) => k % n !== i && k % n !== (i + 1) % n && distance(at(k), at(i), at(i + 1)) < TOUCH,
      );
      const apart = j !== i + 1 && (j + 1) % n !== i;
      if (touching || meets || (apart && crosses(at(i), at(i + 1), at(j), at(j + 1))))
        throw Error("Invalid obstacle: outline crosses or touches itself");
    }
  if (area < 0) local.reverse();

  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const points = local.map(([a, b]): Point => [x + a * cos + b * sin, z - a * sin + b * cos]);
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const radius = Math.max(...points.map((p) => Math.hypot(p[0] - cx, p[1] - cz)));
  const sea = lapSea(radius, reflect, false, 0, life);
  return { points, x: cx, z: cz, radius, reflect, life, oval: lapOval(points), sea };
}

/** The walls of one water. Shaders and height queries read the same list. */
export class WallSet implements Iterable<Wall> {
  private readonly walls = new Set<Wall>();
  /** Goes up with every change. */
  version = 0;
  get size() {
    return this.walls.size;
  }
  [Symbol.iterator]() {
    return this.walls[Symbol.iterator]();
  }
  /** Brings the lapping to the waves that reach each wall, `size` in metres of significant
   * amplitude. Height follows at once. Spacing eases, so that rings never slide back. */
  meet(size: (wall: Wall) => number, dt: number) {
    for (const wall of this.walls) {
      const { spacing, strength } = wall.sea;
      const sea = lapSea(wall.radius, wall.reflect, !wall.points.length, size(wall), wall.life);
      const most = strength > 0 ? Math.exp(LAP_EASE * dt) : Infinity;
      sea.spacing = Math.min(spacing * most, Math.max(spacing / most, sea.spacing));
      wall.sea = sea;
    }
  }
  add(input: WallObstacle | RoundWall) {
    const wall = makeWall(input);
    this.walls.add(wall);
    this.version++;
    return {
      remove: () => {
        if (this.walls.delete(wall)) this.version++;
      },
    };
  }
}

const isWall = (input: object): input is WallObstacle =>
  "outline" in input || "halfWidth" in input || "halfLength" in input;

const isRoundWall = (input: object): input is RoundWall =>
  "radius" in input && "reflect" in input && input.reflect !== undefined;

type RoundObstacle = ReturnType<
  typeof import("../webgl2/contacts.js").createContacts
>["addObstacle"];
export type AddObstacle = {
  /** A post or a mesh, by its bounding circle: foam at the waterline and ripples round it. */
  (...input: Parameters<RoundObstacle>): { remove(): void };
  /** The same for a fixed post or rock that waves also lap at, sending out rings. */
  (post: RoundWall, opts?: { foam?: number }): { remove(): void };
  /** A fixed box or outline with vertical sides: water laps at it, rings of ripples and foam leave
   * it, and wind waves and swell come back off it. */
  (wall: WallObstacle): { remove(): void };
};
/** Sends boxes and outlines to the walls and everything else to the contact foam. A circle with
 * `reflect` goes to both. */
export function obstacles(round: RoundObstacle, walls?: WallSet): AddObstacle {
  return (
    input: WallObstacle | RoundWall | Parameters<RoundObstacle>[0],
    opts?: { foam?: number },
  ) => {
    if (!isWall(input) && !isRoundWall(input)) return round(input, opts);
    if (!walls) throw Error("Walls need Water, not a bare WaterRenderer");
    if (isWall(input)) return walls.add(input);
    makeWall(input); // throws before either list changes
    const contact = round(input, opts);
    const wall = walls.add(input);
    return {
      remove() {
        contact.remove();
        wall.remove();
      },
    };
  };
}
