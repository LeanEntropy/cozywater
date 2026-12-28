import { MathUtils, Vector2, Vector4 } from "three";
import {
  LAP_JOIN,
  LAP_REACH,
  type LapOval,
  type LapSea,
  lapHeight,
  lapRound,
  lapWay,
} from "./lapping.js";
import { swellUniforms, WIND_WAVES, windWaveTable } from "./params.js";

// Waves that come back off solid vertical walls. Every open-water wave (wind waves and swell) that
// meets a wall gets two additions, summed onto the untouched incoming wave:
//
//   return  leaves the wall along the shortest way wave -> wall point -> here. That distance is
//           its phase, so the crest is mirrored off a flat side, turns into an arc round a corner,
//           always travels outwards at the wave's own speed and never tears between the two.
//   lee     takes the incoming wave away behind the wall. Its edge softens with distance as the
//           wave bends in from both sides, and long waves pass a small object almost unchanged.
//
// This file, shaders/walls.glsl.ts and tsl/walls.ts are direct translations of each other.

/** Distance (m) from the bounding circle at which a wall stops affecting the water. */
export const WALL_RANGE = 24;
/** Longest way a returning wave travels: metres, and wavelengths. */
export const WALL_REACH = [16, 2.5] as const;
/** Height of the return at the wall for `reflect` 1, relative to the waves that arrive. */
export const WALL_GAIN = 3;
/** One wave leads the return: the longest wind wave carries the height of the whole chop, so a
 * single crest line leaves the wall. The others only roughen it, at this share of their own. */
export const WALL_DETAIL = 0.3;
/** A returning crest is a narrow ridge between wide flat troughs, exp(peak * (sin - 1)), scaled
 * to a crest of 1 around a mean level of 0. */
export const WALL_RIDGE = (() => {
  const peak = 5;
  let mean = 0;
  for (let i = 0; i < 64; i++) mean += Math.exp(peak * (Math.sin((i * Math.PI) / 32) - 1)) / 64;
  const scale = 1 / (1 - mean);
  return { peak, scale, mean: mean * scale };
})();

/** How much light the returning crest lets through at its steepest. */
export const WALL_GLOW = 0.3;

export interface Wall {
  /** Corners in world x, z, ordered so that (dz, -dx) of a side points out of the wall. A circle
   * has none: water laps at it, but it sends no waves back. */
  readonly points: readonly (readonly [number, number])[];
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly reflect: number;
  /** Share of the longest range that rings travel, 0.1 to 1. */
  readonly life: number;
  /** What its rings turn into further out. */
  readonly oval: LapOval;
  /** What the waves of the moment make at it. */
  sea: LapSea;
}

/** One plane wave: height = amp * sin(k * dot(dir, xz) + phase). */
export interface PlaneWave {
  dx: number;
  dz: number;
  k: number;
  amp: number;
  phase: number;
  /** amplitude it returns with, before `reflect` */
  back: number;
}

const smooth = (a: number, b: number, x: number) => MathUtils.smoothstep(x, a, b);
const swell = swellUniforms();
/** Plane waves in all: the wind waves first, then the swell. */
export const WALL_WAVES = windWaveTable.length + swell.a.length;

/** The wind waves and swell of a moment as plane waves. */
export function planeWaves(t: number, windAmp: number, windDirDeg: number, swellAmp: number) {
  const waves: PlaneWave[] = [];
  windWaveTable.forEach((w, i) => {
    const r = MathUtils.degToRad(windDirDeg + (WIND_WAVES[i]?.offDeg ?? 0));
    const phase = w.phase - w.omega * t;
    const back = windAmp * (i ? WALL_DETAIL * w.amp : 1);
    waves.push({ dx: Math.cos(r), dz: Math.sin(r), k: w.k, amp: w.amp * windAmp, phase, back });
  });
  swell.a.forEach((a, i) => {
    const b = swell.b[i];
    const amp = a.w * swellAmp;
    if (b) waves.push({ dx: a.x, dz: a.y, k: a.z, amp, phase: b.y - b.x * t, back: amp / 2 });
  });
  return waves;
}

/** The two corners of a wall furthest across a wave: the edges of its lee. */
function flanks({ points }: Wall, { dx, dz }: PlaneWave) {
  let lo = Infinity;
  let hi = -Infinity;
  let low = points[0] ?? ([0, 0] as const);
  let high = low;
  for (const p of points) {
    const across = dx * p[1] - dz * p[0];
    if (across < lo) {
      lo = across;
      low = p;
    }
    if (across > hi) {
      hi = across;
      high = p;
    }
  }
  return { lo, hi, low, high };
}

/** The waves of a moment as both renderers read them. */
export function wallWaveUniforms(walls: Iterable<Wall>, t: number, windDirDeg: number) {
  const list = planeWaves(t, 1, windDirDeg, 1);
  const all = [...walls];
  return {
    circles: all.map(({ x, z, radius, sea }) => new Vector4(x, z, radius, sea.back)),
    laps: all.map(({ oval, sea }) => new Vector4(sea.spacing, oval.half, sea.strength, sea.range)),
    waves: list.map((w) => new Vector4(w.dx, w.dz, w.k, w.amp)),
    phases: list.map((w) => new Vector2(w.phase % (2 * Math.PI), w.back)),
    flanks: all.flatMap((wall) =>
      list.map((w) => {
        const { low, high } = flanks(wall, w);
        return new Vector4(low[0], low[1], high[0], high[1]);
      }),
    ),
  };
}

/** The shapes of the walls as both renderers read them. */
export function wallUniforms(walls: Iterable<Wall>) {
  const spans: Vector2[] = [];
  const edges: Vector4[] = [];
  const ovals: Vector4[] = [];
  for (const { points, oval } of walls) {
    ovals.push(new Vector4(oval.x, oval.z, oval.fx, oval.fz));
    spans.push(new Vector2(edges.length, edges.length + points.length));
    points.forEach(([ax, az], i) => {
      const [bx, bz] = points[(i + 1) % points.length] as [number, number];
      edges.push(new Vector4(ax, az, bx, bz));
    });
  }
  // Shaders cannot hold an empty list.
  if (spans.length && !edges.length) edges.push(new Vector4());
  return { spans, edges, ovals };
}

/** Nearest point of the outline and the distance to it, 0 inside. A point inside takes the height
 * of the nearest side, so the surface meets the wall. */
function nearest({ points, radius, x: cx, z: cz }: Wall, x: number, z: number) {
  if (!points.length) {
    const away = Math.max(Math.hypot(x - cx, z - cz), 1e-4);
    const q = radius / away;
    const foot: [number, number] = [cx + (x - cx) * q, cz + (z - cz) * q];
    return { foot, d: Math.max(away - radius, 0) };
  }
  let inside = false;
  let best = Infinity;
  let foot: [number, number] = [x, z];
  for (let i = 0; i < points.length; i++) {
    const [ax, az] = points[i] as [number, number];
    const [bx, bz] = points[(i + 1) % points.length] as [number, number];
    const ex = bx - ax;
    const ez = bz - az;
    const q = MathUtils.clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1);
    const fx = ax + ex * q;
    const fz = az + ez * q;
    const d = (x - fx) ** 2 + (z - fz) ** 2;
    if (d < best) {
      best = d;
      foot = [fx, fz];
    }
    if (az > z !== bz > z && x < ax + (ex * (z - az)) / ez) inside = !inside;
  }
  return { foot, d: inside ? 0 : Math.sqrt(best) };
}

function wallWave(wall: Wall, x: number, z: number, w: PlaneWave) {
  const { points } = wall;
  const { dx, dz, k } = w;
  const length = (2 * Math.PI) / k;
  let path = Infinity;
  let way = 0;
  let turn = 1; // cosine between the arriving and the leaving direction
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as [number, number];
    const b = points[(i + 1) % points.length] as [number, number];
    const side = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tx = (b[0] - a[0]) / side;
    const tz = (b[1] - a[1]) / side;
    const ex = x - a[0];
    const ez = z - a[1];
    const height = ex * tz - ez * tx;
    if (height < -0.001) continue; // this side faces away
    const off = Math.max(height, 0);
    const dt = dx * tx + dz * tz;
    const dn = Math.sqrt(Math.max(1 - dt * dt, 1e-4));
    const s = ex * tx + ez * tz - (off * dt) / dn;
    const q = MathUtils.clamp(s, 0, side);
    const cx = ex - tx * q;
    const cz = ez - tz * q;
    const flat = q === s;
    const r = flat ? off / dn : Math.hypot(cx, cz);
    const p = dx * (a[0] + tx * q) + dz * (a[1] + tz * q) + r;
    if (p >= path) continue;
    path = p;
    way = r;
    turn = flat ? dt * dt + dn * (dx * tz - dz * tx) : (cx * dx + cz * dz) / Math.max(r, 1e-4);
  }
  const { lo, hi, low, high } = flanks(wall, w);
  const width = hi - lo;
  const size = (width * width) / (width * width + 0.25 * length * length);

  const reach = Math.min(WALL_REACH[1] * length, WALL_REACH[0]);
  const fade = Math.max(0, 1 - way / reach);
  const back = WALL_GAIN * wall.sea.back * w.back * smooth(0, 1, 1 - turn) * fade * fade;

  const at = dx * x + dz * z;
  const across = dx * z - dz * x;
  const pass = (corner: readonly [number, number], sign: number) => {
    const ex = x - corner[0];
    const ez = z - corner[1];
    const detour = Math.max(Math.hypot(ex, ez) - dx * ex - dz * ez, 0);
    const v = sign * 2 * Math.sqrt(detour / length);
    return 0.5 - (0.5 * v) / Math.sqrt(1 + v * v);
  };
  const open = Math.min(1, pass(low, across > lo ? 1 : -1) + pass(high, across < hi ? 1 : -1));
  const edge = MathUtils.lerp(
    dx * low[0] + dz * low[1],
    dx * high[0] + dz * high[1],
    MathUtils.clamp((across - lo) / width, 0, 1),
  );
  const behind = at - edge;
  const lee = (1 - open) * smooth(0, 0.3 * width, behind) * (1 - smooth(10, 22, behind));
  const th = k * path + w.phase;
  const shape = WALL_RIDGE.scale * Math.exp(WALL_RIDGE.peak * (Math.sin(th) - 1)) - WALL_RIDGE.mean;
  return size * (back * shape - w.amp * lee * Math.sin(k * at + w.phase));
}

/** Height (m) the walls add at a world (x, z) of the given depth: the CPU twin of the shaders'
 * wallWaves(). */
export function wallHeight(
  walls: Iterable<Wall>,
  x: number,
  z: number,
  depth: number,
  t: number,
  wind: { amp: number; dirDeg: number },
  swellAmp: number,
  cycles: number,
) {
  let y = 0;
  let waves: PlaneWave[] | undefined;
  let way = Infinity;
  const lap = { spacing: 0, strength: 0, range: 0 };
  for (const wall of walls) {
    const far = Math.hypot(x - wall.x, z - wall.z) - wall.radius;
    if (far >= WALL_RANGE) continue;
    const { foot, d } = nearest(wall, x, z);
    const [px, pz] = d === 0 ? foot : [x, z];
    const { sea } = wall;
    const size = sea.spacing;
    const round = lapRound(wall.oval, x, z);
    if (Math.min(far, round) < size * LAP_REACH) {
      const s = lapWay(d, round, size);
      const mine = way === Infinity ? 1 : MathUtils.clamp(0.5 + (way - s) / (2 * LAP_JOIN), 0, 1);
      way = mine === 1 ? s : way + (s - way) * mine - LAP_JOIN * mine * (1 - mine);
      for (const key of ["spacing", "strength", "range"] as const)
        lap[key] += (sea[key] - lap[key]) * mine;
    }
    if (!wall.points.length) continue;
    waves ??= planeWaves(t, wind.amp, wind.dirDeg, swellAmp);
    let sum = 0;
    for (const w of waves) if (w.amp > 1e-5) sum += wallWave(wall, px, pz, w);
    y += sum * (1 - smooth(0.6 * WALL_RANGE, WALL_RANGE, far));
  }
  return y + smooth(0.02, 0.2, depth) * lapHeight(x, z, t, cycles, way, lap);
}
