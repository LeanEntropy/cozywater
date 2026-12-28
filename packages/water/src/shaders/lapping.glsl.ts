import {
  LAP_BAY,
  LAP_BENDS,
  LAP_CLOCK,
  LAP_FORCE,
  LAP_HEIGHT,
  LAP_JOIN,
  LAP_PEAK,
  LAP_RIDGE,
  LAP_ROUND,
  LAP_STRETCH,
  LAP_SWING,
} from "../core/lapping.js";

const f = (v: number) => v.toFixed(7);
const [mean, change, fx, fz, ring, phase] = LAP_FORCE;

/** Lapping round walls, shared by both stages. core/lapping.ts lapHeight() is the CPU twin and
 * explains the terms. Needs uTime and
 * uWallBeat. */
export const LAPPING_GLSL = /* glsl */ `
struct Lap {
  float d;        // way out from the walls, in rings
  float spacing;  // m
  float share;    // strength at the walls near by, faded where there is no lapping
  float range;    // how far rings go, in rings
  float ring;     // a whole number on every ring
  float beat;     // the same at the wall
  float come;     // a whole number on every crest coming in
  float force;    // strength of the ring here
  vec2 grad;      // slope of the way out (1/m)
};
// size of the oval through p in x, its slope in yz; oval: centre and focus, half_: half its length
vec3 lapRound(vec2 p, vec4 oval, float half_) {
  vec2 a = p - oval.xy - oval.zw, b = p - oval.xy + oval.zw;
  float la = length(a), lb = length(b);
  return vec3(0.5 * (la + lb) - half_, 0.5 * (a / max(la, 1e-4) + b / max(lb, 1e-4)));
}
// adds a wall; near: its nearest point and the distance to it, sea: see uWallLaps
void lapJoin(inout Lap lap, vec2 p, vec3 near, vec3 oval, vec4 sea) {
  float spacing = sea.x;
  vec2 off = near.z > 0.0 ? (p - near.xy) / near.z : vec2(0.0);
  if (oval.x < ${f(LAP_BAY)} * near.z) oval = ${f(LAP_BAY)} * vec3(near.z, off);
  float wide = spacing * ${f(LAP_ROUND)};
  float h = min(near.z / wide, 1.0);
  float m = h * h * (3.0 - 2.0 * h);
  float q = mix(near.z, oval.x, m) / spacing;
  vec2 grad = off * (1.0 - m + 6.0 * h * (1.0 - h) / wide * (oval.x - near.z)) + oval.yz * m;
  float stretch = 1.0 / (1.0 + ${f(LAP_STRETCH)} * max(q, 0.0));
  float s = q * stretch;
  float mine = lap.d > 1e8 ? 1.0 : clamp(0.5 + (lap.d - s) * ${f(0.5 / LAP_JOIN)}, 0.0, 1.0);
  lap.d = mine == 1.0 ? s : mix(lap.d, s, mine) - ${f(LAP_JOIN)} * mine * (1.0 - mine);
  lap.grad = mix(lap.grad, grad * stretch * stretch / spacing, mine);
  lap.spacing = mix(lap.spacing, spacing, mine);
  lap.share = mix(lap.share, sea.z, mine);
  lap.range = mix(lap.range, sea.w, mine);
}
// uneven timing: the ring count and its rate of change
vec2 lapClock(float u) {
  vec2 v = vec2(u, 1.0);
${LAP_CLOCK.map(([size, every]) => {
  const k = f((2 * Math.PI) / every);
  return `  v += ${f(size)} * vec2(sin(${k} * u), ${k} * cos(${k} * u));`;
}).join("\n")}
  return v;
}
float lapRidge(float u) {
  return ${f(LAP_RIDGE.scale)} * exp(${f(LAP_PEAK)} * (cos(6.2831853 * u) - 1.0));
}
// height in x, slope in yz; grid: the distance between samples (m)
vec3 lapWave(vec2 p, inout Lap lap, float grid) {
  if (lap.d >= lap.range || lap.share <= 0.0) return vec3(0.0);
  float s = lap.d;
  float beat = -uWallBeat;
  vec2 bend = vec2(0.0);
${LAP_BENDS.map(
  ([x, z, drift, start, size]) => `  {
    float a = dot(p, vec2(${f(x)}, ${f(z)})) + ${f(drift)} * uTime + ${f(start)};
    beat += ${f(size)} * sin(a);
    bend += ${f(size)} * cos(a) * vec2(${f(x)}, ${f(z)});
  }`,
).join("\n")}
  vec2 gone = lapClock(s + beat), come = lapClock(beat - s * ${f(1 / LAP_SWING[1])});
  lap.ring = gone.x;
  lap.beat = lapClock(beat).x;
  lap.come = come.x;
  float th = dot(p, vec2(${f(fx)}, ${f(fz)})) + ${f(ring)} * (s + beat) + ${f(phase)};
  lap.force = ${f(mean)} + ${f(change)} * sin(th);
  float fade = 1.0 - s / lap.range;
  float cell = grid * length(lap.grad);
  float fine = fade * fade * (1.0 - smoothstep(0.3, 0.55, cell));
  float out_ = lap.force * fine;
  float decay = ${f(LAP_HEIGHT[1])} * exp(${f(-LAP_SWING[0])} * s) * (1.0 - smoothstep(0.8, 1.4, cell));
  float left = lap.range - s, swing = decay * min(1.0, left);
  float a = lapRidge(gone.x);
  float b = lapRidge(come.x);
  vec2 stronger = ${f(change)} * cos(th) * (vec2(${f(fx)}, ${f(fz)}) + ${f(ring)} * (lap.grad + bend)) * fine
    - 2.0 / lap.range * out_ / fade * lap.grad;
  vec2 slope = stronger * (a - ${f(LAP_RIDGE.mean)})
    - ${f(2 * Math.PI * LAP_PEAK)} * out_ * a * sin(6.2831853 * gone.x) * gone.y * (lap.grad + bend)
    - (left < 1.0 ? decay : 0.0) * (b - ${f(LAP_RIDGE.mean)}) * lap.grad
    - swing * (${f(LAP_SWING[0])} * (b - ${f(LAP_RIDGE.mean)}) * lap.grad
      + ${f(2 * Math.PI * LAP_PEAK)} * b * sin(6.2831853 * come.x) * come.y
        * (bend - ${f(1 / LAP_SWING[1])} * lap.grad));
  return ${f(LAP_HEIGHT[0])} * lap.spacing * lap.share
    * vec3(out_ * (a - ${f(LAP_RIDGE.mean)}) + swing * (b - ${f(LAP_RIDGE.mean)}), slope);
}
`;

/** What the lapping looks like, fragment stage only. */
export const LAP_FOAM_GLSL = /* glsl */ `
// Slope of the fine ripples that ride on the rings and run a little ahead of each crest.
vec2 lapFine(vec2 p, Lap lap, float footprint) {
  if (lap.d >= lap.range || lap.share <= 0.0) return vec2(0.0);
  float u = lap.ring;
  float fade = 1.0 - lap.d / lap.range;
  float front = 0.35 + 0.65 * (0.5 + 0.5 * cos(6.2831853 * (u - 0.18)));
  float detail = 1.0 - smoothstep(0.05, 0.12, footprint / lap.spacing);
  float broad = texture2D(tRipple, p / 5.0).b;
  return lap.grad / max(length(lap.grad), 1e-4) * lap.share * fade * front * detail
    * (0.16 * sin(6.2831853 * 4.0 * u + 5.0 * broad) + 0.08 * sin(6.2831853 * 7.0 * u - 7.0 * broad));
}
// A torn white edge that rides the swing at the sides, a bright line on every ring that thins and
// tears as it leaves, and the lace it drags behind it. Ring lines in x, white foam in y, shade of
// the water near the wall in z.
vec3 lapFoam(vec2 p, Lap lap, float footprint) {
  if (lap.d >= lap.range || lap.share <= 0.0) return vec3(0.0);
  float s = lap.d, t = uTime;
  float soft = footprint / lap.spacing;
  float amount = lap.share * 2.0;
  // rings carry foam in larger waves only
  float white = smoothstep(0.35, 1.0, amount);
  float strong = min(1.0, amount);
  float fade = 1.0 - s / lap.range;
  vec2 broad = texture2D(tRipple, p / 7.0 + vec2(0.013, -0.009) * t).ba;
  vec3 fine = texture2D(tFoam, p / 1.6 + vec2(0.011, 0.007) * t).rgb;
  vec3 lace = texture2D(tFoam, p / 3.4 + 0.08 * broad - vec2(0.006, 0.01) * t).rgb;
  // two sizes of foam taking turns along the ring, so that its clumps never fall into step
  vec2 patch_ = texture2D(tRipple, p / 13.0 - vec2(0.004, 0.007) * t).ab;
  float clump = mix(fine.g, lace.g, 0.25 + 0.6 * patch_.x) + 0.35 * (patch_.y - 0.5);

  // ahead of the crest is positive, the water it has passed negative
  float off = fract(lap.ring + 0.5) - 0.5;
  float width = max(mix(0.035, 0.12, fade * fade) * (0.4 + 1.2 * broad.y), 0.7 * soft);
  float line = exp(-off * off / (width * width));
  // whole at the wall, then more and more of it is missing
  float left = 0.06 + 0.64 * broad.x + 0.36 * clump + 0.45 * (lap.force - 0.74);
  float gaps = smoothstep(0.52 - 0.6 * fade, 0.72 - 0.45 * fade, left);
  float rings = line * gaps * (0.25 + 0.75 * fade) * smoothstep(0.0, 0.25, fade);
  // the wave coming in has no foam, only a soft sheen that gathers towards the wall
  float near = fract(lap.come + 0.5) - 0.5;
  rings = max(rings, (0.14 + 0.16 * broad.x) * exp(-near * near * 130.0) * smoothstep(0.22, 0.83, fade));

  // the water's edge on the wall: always there, swinging in and out with the lapping
  float rise = 0.5 + 0.5 * cos(6.2831853 * lap.beat);
  float wide = 0.05 + 0.16 * rise * (0.4 + broad.x);
  float edge = 1.0 - smoothstep(0.35 * wide, wide + 0.06 + soft, s + 0.16 * (0.5 - clump));
  float foam = edge * mix(0.55, 1.0, smoothstep(0.3, 0.6, clump));
  // the crest carries foam off the wall and leaves lace behind it that dissolves into specks
  float young = smoothstep(0.35, 0.95, fade);
  float trail = off < 0.0 ? exp(off * 4.5) : exp(-off * off * 120.0);
  float cover = young * lap.force * max(line, 0.6 * trail);
  foam = max(foam, 0.85 * white * smoothstep(0.78 - 0.62 * cover, 1.08 - 0.62 * cover, clump + 0.12)
    * smoothstep(0.03, 0.25, cover));
  return vec3(min(1.0, rings * amount * white), min(1.0, foam * strong), strong * exp(-0.6 * s) * smoothstep(0.0, 0.25, fade));
}
`;
