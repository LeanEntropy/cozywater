import { LAP_REACH } from "../core/lapping.js";
import { WIND_WAVE_FADE, windWaveTable } from "../core/params.js";
import { WALL_GAIN, WALL_RANGE, WALL_REACH, WALL_RIDGE, WALL_WAVES } from "../core/walls.js";
import { LAPPING_GLSL } from "./lapping.glsl.js";

const f = (v: number) => v.toFixed(7);
const count = windWaveTable.length;

/** Waves coming back off walls and the lee behind them, shared verbatim by both stages of the
 * surface shader and the boundary test. core/walls.ts wallHeight() is the CPU twin and explains
 * the terms. Compiled only while there are walls:
 * CW_WALLS of them, with CW_WALL_EDGES sides in all. */
export const WALLS_GLSL = /* glsl */ `
#ifdef CW_WALLS
uniform float uWallBeat;                // rings since the start
uniform float uWallOn;                  // 0: a body the walls do not belong to
uniform vec4 uWalls[CW_WALLS];          // bounding circle x, z, radius, strength of the return
uniform vec2 uWallSpan[CW_WALLS];       // first side, end; the same for a circle
uniform vec4 uWallLaps[CW_WALLS];       // ring spacing, half the oval round it, strength, range
uniform vec4 uWallOvals[CW_WALLS];      // centre and focus of that oval
uniform vec4 uWallEdges[CW_WALL_EDGES]; // side from xy to zw, (dz, -dx) points out
uniform vec4 uWallWaves[${WALL_WAVES}];         // direction x, z, wavenumber, relative amplitude
uniform vec2 uWallPhase[${WALL_WAVES}];         // phase, relative amplitude of the return
uniform vec4 uWallFlanks[CW_WALLS * ${WALL_WAVES}]; // per wall and wave: its outermost corners

// nearest point of the outline in xy, distance to it in z (0 inside)
vec3 wallNear(vec2 p, vec4 wall, int first, int end) {
  if (first == end) {
    vec2 e = p - wall.xy;
    float l = max(length(e), 1e-4);
    return vec3(wall.xy + e * wall.z / l, max(l - wall.z, 0.0));
  }
  bool inside = false;
  float best = 1e9;
  vec2 foot = p;
  for (int i = first; i < end; i++) {
    vec2 a = uWallEdges[i].xy, b = uWallEdges[i].zw, e = b - a;
    vec2 c = a + e * clamp(dot(p - a, e) / dot(e, e), 0.0, 1.0);
    float d = dot(p - c, p - c);
    if (d < best) { best = d; foot = c; }
    if ((a.y > p.y) != (b.y > p.y) && p.x < a.x + e.x * (p.y - a.y) / e.y) inside = !inside;
  }
  return vec3(foot, inside ? 0.0 : sqrt(best));
}
float wallPass(vec2 e, vec2 d, float len, float side) {
  float v = side * 2.0 * sqrt(max(length(e) - dot(d, e), 0.0) / len);
  return 0.5 - 0.5 * v / sqrt(1.0 + v * v);
}
// height in x, slope in yz, steepness of the returning ridge in w
vec4 wallWave(vec2 p, vec2 d, float k, float amp, float turned, float phase, int first, int end,
  vec4 flanks) {
  float len = 6.2831853 / k;
  float path = 1e9, way = 0.0;
  vec2 leave = d;
  for (int i = first; i < end; i++) {
    vec2 a = uWallEdges[i].xy, t = uWallEdges[i].zw - a, e = p - a;
    float side = length(t);
    t /= side;
    float off = e.x * t.y - e.y * t.x;
    if (off < -0.001) continue;             // this side faces away
    off = max(off, 0.0);
    float dt = dot(d, t), dn = sqrt(max(1.0 - dt * dt, 1e-4));
    float s = dot(e, t) - off * dt / dn;
    float q = clamp(s, 0.0, side);
    vec2 c = e - t * q;
    bool mirrored = q == s;
    float r = mirrored ? off / dn : length(c);
    float l = dot(d, a + t * q) + r;
    if (l < path) {
      path = l;
      way = r;
      leave = mirrored ? dt * t + dn * vec2(t.y, -t.x) : c / max(r, 1e-4);
    }
  }
  vec2 low = flanks.xy, high = flanks.zw;
  float lo = d.x * low.y - d.y * low.x, hi = d.x * high.y - d.y * high.x;
  float width = hi - lo;
  float size = width * width / (width * width + 0.25 * len * len);

  float reach = min(${f(WALL_REACH[1])} * len, ${f(WALL_REACH[0])});
  float fade = max(0.0, 1.0 - way / reach);
  float back = ${f(WALL_GAIN)} * turned * smoothstep(0.0, 1.0, 1.0 - dot(leave, d)) * size;
  float th = k * path + phase;
  float ridge = ${f(WALL_RIDGE.scale)} * exp(${f(WALL_RIDGE.peak)} * (sin(th) - 1.0));
  float shape = ridge - ${f(WALL_RIDGE.mean)};
  float rise = ${f(WALL_RIDGE.peak)} * cos(th) * ridge;
  vec4 wave = back * fade
    * vec4(fade * shape, leave * (k * fade * rise - 2.0 / reach * shape), k * fade * ridge * ridge);

  float at = dot(d, p), across = d.x * p.y - d.y * p.x;
  float open = min(1.0, wallPass(p - low, d, len, across > lo ? 1.0 : -1.0)
    + wallPass(p - high, d, len, across < hi ? 1.0 : -1.0));
  float behind = at - mix(dot(d, low), dot(d, high), clamp((across - lo) / width, 0.0, 1.0));
  float lee = size * amp * (1.0 - open) * smoothstep(0.0, 0.3 * width, behind)
    * (1.0 - smoothstep(10.0, 22.0, behind));
  th = k * at + phase;
  return wave - lee * vec4(sin(th), d * k * cos(th), 0.0);
}
// spacing: the distance between samples (m), as in windWaves
${LAPPING_GLSL}
vec4 wallWaves(vec2 xz, float depth, float windAmp, float swellAmp, float spacing, out Lap lap,
  out vec3 lapping) {
  vec4 sum = vec4(0.0);
  lapping = vec3(0.0);
  lap = Lap(1e9, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, vec2(0.0));
  if (uWallOn < 0.5) return sum;
  for (int w = 0; w < CW_WALLS; w++) {
    float away = distance(xz, uWalls[w].xy) - uWalls[w].z;
    if (away >= ${f(WALL_RANGE)}) continue;
    int first = int(uWallSpan[w].x), end = int(uWallSpan[w].y);
    vec2 p = xz;
    vec4 sea = uWallLaps[w];
    vec3 oval = lapRound(xz, uWallOvals[w], sea.y);
    if (min(away, oval.x) < sea.x * ${f(LAP_REACH)}) {
      vec3 near = wallNear(xz, uWalls[w], first, end);
      if (near.z == 0.0) p = near.xy;
      lapJoin(lap, xz, near, oval, sea);
    }
    if (first == end) continue;
    float edge = 1.0 - smoothstep(${f(0.6 * WALL_RANGE)}, ${f(WALL_RANGE)}, away);
    for (int i = 0; i < ${WALL_WAVES}; i++) {
      vec4 a = uWallWaves[i];
      float len = 6.2831853 / a.z;
      float amp = (i < ${count} ? windAmp : swellAmp) * edge
        * (1.0 - smoothstep(len * ${f(WIND_WAVE_FADE[0])}, len * ${f(WIND_WAVE_FADE[1])}, spacing));
      if (amp > 1e-5)
        sum += wallWave(p, a.xy, a.z, amp * a.w, amp * uWallPhase[i].y * uWalls[w].w,
          uWallPhase[i].x, first, end, uWallFlanks[w * ${WALL_WAVES} + i]);
    }
  }
  lap.share *= smoothstep(0.02, 0.2, depth);
  lapping = lapWave(xz, lap, spacing);
  return sum;
}
#endif
`;
