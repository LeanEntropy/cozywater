// Deterministic boat paths for the wake seam checks. Every pose is precomputed at 60 Hz, so
// the raw field check and the visible page replay the same run frame for frame.

const { PI, cos, sin, sign, abs, floor } = Math;
export const STEP = 1 / 60;

export interface BoatPose {
  x: number;
  z: number;
  /** m/s, never negative. A reversing boat turns its travel direction, not its hull. */
  speed: number;
  /** Unit travel direction. */
  dirX: number;
  dirZ: number;
  /** Hull heading, as in the public Pose: local +Z points along (sin, cos). */
  yaw: number;
}
export interface SeamScene {
  name: string;
  kind: "control" | "turn" | "reversal" | "random";
  poses: BoatPose[];
  /** Frames to capture. */
  captures: number[];
  /** Keep the field centred on the hull. Otherwise it stays at the origin. */
  follow: boolean;
}

/** Straight length, arc radius and signed angle, or a turn on the spot. */
type Piece = ["line", number] | ["arc", number, number] | ["turn", number];
type Start = readonly [x: number, z: number, heading: number];

function pose(x: number, z: number, heading: number, velocity: number): BoatPose {
  const speed = abs(velocity);
  // A stopped box source reports (0, 1), see core/sources.ts.
  const gear = velocity < 0 ? -1 : 1;
  return {
    x,
    z,
    speed,
    dirX: speed ? gear * cos(heading) : 0,
    dirZ: speed ? gear * sin(heading) : 1,
    yaw: Math.atan2(cos(heading), sin(heading)),
  };
}

function along(pieces: readonly Piece[], start: Start, distance: number, speed: number) {
  let [x, z, h] = start,
    left = distance;
  for (const p of pieces) {
    if (p[0] === "turn") {
      h += p[1];
      continue;
    }
    const d = Math.min(left, p[0] === "line" ? p[1] : p[1] * abs(p[2]));
    if (p[0] === "line") {
      x += d * cos(h);
      z += d * sin(h);
    } else {
      const r = p[1] * sign(p[2]),
        next = h + d / r;
      x += r * (sin(next) - sin(h));
      z -= r * (cos(next) - cos(h));
      h = next;
    }
    left -= d;
    if (left <= 1e-9) break;
  }
  return pose(x, z, h, speed);
}

const CAPTURES = [0.45, 0.6, 0.75, 1];
function scene(
  name: string,
  speed: number,
  seconds: number,
  pieces: readonly Piece[],
  start: Start,
  stopAfter = Number.POSITIVE_INFINITY,
): SeamScene {
  const frames = floor(seconds * 60);
  const control = name.startsWith("straight");
  return {
    name,
    kind: control ? "control" : "turn",
    follow: control,
    captures: CAPTURES.map((share) => floor(frames * share)),
    poses: Array.from({ length: frames + 2 }, (_, i) =>
      along(pieces, start, Math.min(i, stopAfter) * speed * STEP, i > stopAfter ? 0 : speed),
    ),
  };
}

function reversal(name: string, braking: number, turn: number): SeamScene {
  let x = -6,
    z = 0,
    h = 0;
  const poses = Array.from({ length: 422 }, (_, i) => {
    const v = Math.max(-4, 4 - braking * Math.max(0, i * STEP - 2));
    h += (turn * v * STEP) / 4;
    x += cos(h) * v * STEP;
    z += sin(h) * v * STEP;
    return pose(x, z, h, v);
  });
  return { name, kind: "reversal", follow: false, captures: [180, 240, 300, 360, 420], poses };
}

function randomPath(index: number): SeamScene {
  let seed = 7919 * (index + 1);
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 4; i++) random();
  const speed = 1 + random() * 5,
    frames = 300 + floor(random() * 300);
  let x = 0,
    z = 0,
    h = random() * 2 * PI,
    curvature = 0;
  const poses = Array.from({ length: frames + 2 }, (_, i) => {
    if (i % 40 === 0) curvature = (random() * 2 - 1) / 0.7;
    h += curvature * speed * STEP;
    x += cos(h) * speed * STEP;
    z += sin(h) * speed * STEP;
    return pose(x, z, h, speed);
  });
  return {
    name: `random-${String(index + 1).padStart(2, "0")}`,
    kind: "random",
    follow: true,
    captures: CAPTURES.map((share) => floor(frames * share)),
    poses,
  };
}

const zigzag: Piece[] = [];
for (let i = 0; i < 8; i++) zigzag.push(["line", 5], ["turn", ((i % 2 ? 1 : -1) * 70 * PI) / 180]);
const uturn: Piece[] = [
  ["line", 16],
  ["arc", 4, PI],
  ["line", 40],
];
const corner: Piece[] = [
  ["line", 16],
  ["turn", PI / 2],
  ["line", 30],
];
const halfTurn: Piece[] = [
  ["line", 10],
  ["arc", 4, 0.75 * PI],
  ["line", 40],
];
const eight = Array.from({ length: 6 }, (_, i): Piece => ["arc", 5, (i % 2 ? -2 : 2) * PI]);
const circle = (radius: number): Piece[] => [["arc", radius, 99]];

export const uturnAt = (speed: number, seconds: number) =>
  scene(`uturn-4m-${speed}`, speed, seconds, uturn, [-10, -4, 0]);
export const eightAt = (speed: number, seconds: number) =>
  scene(`eight-5m-${speed}`, speed, seconds, eight, [0, 0, 0]);
export const straightAt = (speed: number, seconds: number, x: number) =>
  scene(`straight-${speed}`, speed, seconds, [["line", 99]], [x, 0, 0]);

export function seamScenes(): SeamScene[] {
  return [
    straightAt(5.6, 9, -25),
    straightAt(1, 14, -7),
    uturnAt(5.6, 7),
    uturnAt(2.65, 14),
    eightAt(5.6, 14),
    scene("circle-6m-5.6", 5.6, 16, circle(6), [0, -6, 0]),
    scene("circle-4m-2", 2, 20, circle(4), [0, -4, 0]),
    scene("circle-2m-5.6", 5.6, 10, circle(2), [0, -2, 0]),
    scene("zigzag-5.6", 5.6, 7, zigzag, [-10, 0, (35 * PI) / 180]),
    scene("corner-5.6", 5.6, 6, corner, [-10, -6, 0]),
    scene("turn-then-stop", 5.6, 10, halfTurn, [-8, -4, 0], 240),
    reversal("reverse-1.5", 1.5, 0),
    reversal("reverse-3", 3, 0),
    reversal("reverse-curve-1.5", 1.5, 0.35),
    reversal("reverse-curve-3", 3, 0.35),
    ...Array.from({ length: 40 }, (_, i) => randomPath(i)),
  ];
}
