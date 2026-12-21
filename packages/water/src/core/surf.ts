// Surf: a train of separate breaking waves that travel up a beach and run up the sand.
// CPU twin of `surfGLSL` (webgl2/swash.ts) and `tsl/shore.ts`. Both renderers and the
// height query evaluate these functions with the same numbers.
//
// Crest n of the train sits where psi = n, with
//   psi = clock(p) + crowding * (sqrt(sd + S0) - sqrt(S0))
// where sd is the seaward distance from the waterline (m) and clock(p) the arrival clock at the
// waterline (cycles). The travel time grows like sqrt(distance) because a long wave runs at
// sqrt(g h) over a bed that deepens with distance, so crests slow and bunch up as they shoal,
// and S0 keeps their speed finite at the waterline. Each crest keeps its own height from
// offshore to the top of its run-up: wave groups (the set period) times a per-wave variation.
// Height is capped by depth, so a crest steepens, breaks into foam and flattens to nothing at
// the waterline. From there its bore runs up the sand on a ballistic path and drains back for
// longer than one wave period, so the next bore runs over the previous backwash.

/** Distance offset (m) of the travel time. Sets the crest speed at the waterline. */
export const SURF_S0 = 1;
/** Fraction of the local depth a crest can reach before it is broken down. */
export const SURF_BREAK = 0.42;
/** Height (m) of an average crest at full forcing per unit of `waveBands.amplitude / 0.35`. */
export const SURF_HEIGHT = 0.05;
/** The backwash lasts this many times the uprush. */
export const SURF_DRAIN = 1.3;

export interface SurfShape {
  /** cycles since the start, integrated at the forcing frequency */
  cycles: number;
  /** set phase advance per wave: 2 pi period / setPeriod */
  rate: number;
  incidence: number;
  variation: number;
  crowding: number;
}

function fract(v: number) {
  return v - Math.floor(v);
}
function smoothstep(a: number, b: number, v: number) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Arrival clock at the waterline (cycles) and the spatial set phase of a point. */
export function surfClock(x: number, z: number, s: SurfShape) {
  const patch = Math.sin(x * 0.213 - z * 0.161 + 0.7 * Math.sin(0.155 * x + 0.31 * z));
  // Refraction turns the crests almost parallel to the bank: a weak along-shore lag.
  const along = 0.4 * (0.037 * x + 0.053 * z + 0.12 * patch);
  const set = 0.29 * x + 0.19 * z + patch;
  const clock =
    s.cycles + along * s.incidence + 0.2 * s.variation * Math.sin(s.rate * s.cycles + set);
  return { clock, set, patch };
}

/** Relative height of crest `n`: wave groups at the set period and a per-wave variation. */
export function boreEnergy(n: number, set: number, patch: number, exposure: number, s: SurfShape) {
  const group = 0.8 + 0.27 * Math.sin(s.rate * n + set - 1.1) + 0.08 * patch;
  const single = 0.8 + 0.4 * fract(n * 0.618034);
  return (1 + s.variation * (group * single - 1)) * (1 + 0.19 * exposure);
}

/** Surface height (m above the level), its gradient along the seaward direction and the
 * whitewater cover of the travelling crests at a wet point. `height` is the crest height
 * (m) at full forcing, `reach` the distance (m) over which the crests rise from the open water. */
export function surfWave(
  x: number,
  z: number,
  sd: number,
  depth: number,
  exposure: number,
  height: number,
  reach: number,
  s: SurfShape,
) {
  const shoal = 1 - smoothstep(0, reach, sd);
  if (!(height > 0) || shoal <= 0 || depth <= 0) return { height: 0, slope: 0, foam: 0, near: 0 };
  const { clock, set, patch } = surfClock(x, z, s);
  const root = Math.sqrt(Math.max(0, sd) + SURF_S0);
  const psi = clock + s.crowding * (root - Math.sqrt(SURF_S0));
  const n = Math.floor(psi),
    g = psi - n;
  const a = boreEnergy(n, set, patch, exposure, s),
    b = boreEnergy(n + 1, set, patch, exposure, s);
  const local = a + (b - a) * g;
  const raw = height * shoal * local * 0.7;
  const cap = SURF_BREAK * depth;
  const breaking = smoothstep(0.4, 0.9, raw / cap);
  const scale = Math.min(1, cap / Math.max(1e-5, raw));
  const front = 0.5 - 0.36 * breaking;
  let profile: number, rise: number;
  if (g < 1 - front) {
    const u = 1 - g / (1 - front);
    profile = a * u * u * (3 - 2 * u);
    rise = (-6 * a * u * (1 - u)) / (1 - front);
  } else {
    const u = (g - 1 + front) / front;
    profile = b * u * u * (3 - 2 * u);
    rise = (6 * b * u * (1 - u)) / front;
  }
  const amp = height * shoal * scale;
  const tail = Math.max(0, 1 - g / 0.6);
  const foam =
    breaking * Math.min(1, 0.75 * (smoothstep(1 - front * 0.7, 1, g) * b + tail * tail * a));
  return {
    height: amp * (profile - 0.5 * local),
    slope: (amp * rise * s.crowding) / (2 * root),
    foam,
    near: shoal * local,
  };
}

/** The run-up front (m inland of the waterline) of the bore that reached the waterline
 * `age` cycles ago, for a bore of relative height `energy` and a run-up of `run` metres.
 * Returns the front and the furthest point reached so far. */
export function boreFront(age: number, energy: number, run: number, crowding: number) {
  const reach = run * energy;
  // The uprush starts at the crest speed at the waterline and decelerates.
  const speed = (2 * Math.sqrt(SURF_S0)) / Math.max(1e-4, crowding);
  const peak = (2 * reach) / speed;
  if (!(reach > 0) || age < 0) return { front: 0, mark: 0, peak };
  if (age < peak) {
    const u = 1 - age / peak;
    const front = reach * (1 - u * u);
    return { front, mark: front, peak };
  }
  const u = (age - peak) / (SURF_DRAIN * peak);
  return { front: u < 1 ? reach * (1 - u * u) : 0, mark: reach, peak };
}

/** Speed of the front in metres inland per cycle: the slope of `boreFront` over `age`. */
export function boreSpeed(age: number, energy: number, run: number, crowding: number) {
  const reach = run * energy;
  const { peak } = boreFront(age, energy, run, crowding);
  if (!(reach > 0) || age < 0) return 0;
  if (age < peak) return (2 * reach * (1 - age / peak)) / peak;
  const drain = SURF_DRAIN * peak;
  const u = (age - peak) / drain;
  return u < 1 ? (-2 * reach * u) / drain : 0;
}

/** Strength 0..1 of the foam a bore's front churns up, `age` cycles after it reached the
 * waterline. It starts from nothing, grows as the front runs up the sand and then only fades:
 * through the turn and the whole backwash, without a step. */
export function boreFoam(age: number, peak: number) {
  const p = Math.max(peak, 1e-4);
  const drained = Math.min(1, Math.max(0, (age - p) / (SURF_DRAIN * p)));
  return smoothstep(0, 0.3 * p, age) * (1 - 0.55 * Math.min(1, age / p)) * (1 - drained);
}

/** The run-up fronts (m inland) of the last three bores at a point on the waterline. Index 0
 * is the newest. A newer front can be below an older, still draining one: it runs over it. */
export function runUp(x: number, z: number, run: number, exposure: number, s: SurfShape) {
  const { clock, set, patch } = surfClock(x, z, s);
  const n = Math.floor(clock),
    age = clock - n;
  return [0, 1, 2].map((j) => {
    const energy = boreEnergy(n - j, set, patch, exposure, s);
    return { index: n - j, age: age + j, energy, ...boreFront(age + j, energy, run, s.crowding) };
  });
}
