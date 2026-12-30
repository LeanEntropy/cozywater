// Two crossing loops of the same shape and lap time. Every boat keeps its place in the lap, so
// they cut across each other's wakes but stay more than 4 m apart. There are no race rules here.

/** Half the length and half the width of a loop (m). */
const LONG = 14,
  WIDE = 7.4;
/** Middle, heading of the long axis (radians) and sense of rotation. */
const loops = [
  { x: -3.4, z: 1.7, angle: 0.32, turn: 1 },
  { x: 3.4, z: -1.7, angle: 1.72, turn: 1 },
] as const;
/** Speed (m/s) on the straight side of a loop and round its end. */
const FAST = 7,
  SLOW = 4.9;

/** The loop each boat sails and how far into the lap it starts (0 to 1). */
export const boats = [
  { loop: 0, start: 0 },
  { loop: 1, start: 0.15 },
  { loop: 0, start: 0.5 },
  { loop: 1, start: 0.65 },
] as const;

const speedAt = (a: number) => FAST + (SLOW - FAST) * Math.cos(a) ** 2;
const pace = (a: number) => speedAt(a) / Math.hypot(LONG * Math.sin(a), WIDE * Math.cos(a));

/** The angle on the loop, by time in steps of 1/120 s. */
const STEP = 1 / 120;
const lap: number[] = [];
for (let a = 0; a < 2 * Math.PI; a += STEP * pace(a + (STEP / 2) * pace(a))) lap.push(a);
/** Seconds for a lap. */
export const LAP_S = lap.length * STEP;

export function pilot(boat: (typeof boats)[number], time: number) {
  const at = ((boat.start * LAP_S + time) % LAP_S) / STEP;
  const i = Math.floor(at),
    from = lap[i] ?? 0,
    to = lap[i + 1] ?? 2 * Math.PI;
  const a = from + (to - from) * (at - i);
  const { x, z, angle, turn } = loops[boat.loop];
  const place = (along: number, aside: number): [number, number] => [
    along * Math.cos(angle) - turn * aside * Math.sin(angle),
    along * Math.sin(angle) + turn * aside * Math.cos(angle),
  ];
  const [px, pz] = place(LONG * Math.cos(a), WIDE * Math.sin(a));
  const [dx, dz] = place(-LONG * Math.sin(a), WIDE * Math.cos(a));
  const size = Math.hypot(dx, dz),
    speed = speedAt(a);
  return {
    x: x + px,
    z: z + pz,
    vx: (dx / size) * speed,
    vz: (dz / size) * speed,
    yaw: Math.atan2(dx, dz),
    speed,
    /** Turns to its right (above 0) or left, in 1/m. */
    bend: (turn * LONG * WIDE) / size ** 3,
  };
}

/** A buoy inside each end of the loops. */
export const buoys = loops.flatMap(({ x, z, angle }) =>
  [-1, 1].map((end) => {
    const away = end * (LONG - 5.2);
    return { x: x + away * Math.cos(angle), z: z + away * Math.sin(angle) };
  }),
);
