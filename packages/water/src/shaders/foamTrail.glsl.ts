// The foam trail of a fast boat. core/foamTrail.ts lays the strips. The map holds, seen from above:
// R white foam, G water full of small bubbles round it, B where the ribbons replace the soft wash.

export const FOAM_TRAIL_VERTEX = /* glsl */ `
attribute vec4 place;  // x, z, across, way
attribute vec4 look;   // foam, age (below 0 towards the bow), part, half the width (m)
uniform vec4 uWindow;  // centre x, centre z, size
varying vec4 vPlace;
varying vec4 vLook;
void main() {
  vPlace = place;
  vLook = look;
  gl_Position = vec4((place.xy - uWindow.xy) / uWindow.z * 2.0, 0.0, 1.0);
}
`;

export const FOAM_TRAIL_FRAGMENT = /* glsl */ `
varying vec4 vPlace;
varying vec4 vLook;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float force = vLook.x, old = max(vLook.y, 0.0), bow = max(-vLook.y, 0.0);
  // Metres along and across, so the foam breaks up into round flecks. It lies still on the water,
  // and boils a little as it ages.
  vec2 p = vec2(vPlace.w, vPlace.z * vLook.w + 40.0 * floor(vLook.z + 0.5));
  float clumps = noise(p * vec2(1.7, 2.8) + vec2(0.0, 1.6 * old));
  float flecks = noise(p * vec2(4.2, 8.0) - vec2(1.2 * old, 0.0));
  float fine = noise(p * vec2(9.0, 15.0) + vec2(0.0, 2.0 * old));
  float torn = 0.7 * (clumps - 0.5) + 0.75 * (flecks - 0.5) + 0.6 * (fine - 0.5);
  if (vLook.z > 1.5) {
    // Between the ribbons: water churned up by the engine. It is gone within a second.
    float side = vPlace.z * vLook.w / (0.36 + 0.7 * old);
    float churn = exp(-side * side) * exp(-8.0 * max(old - 0.13, 0.0)) * (1.0 + 0.9 * torn);
    gl_FragColor = vec4(vec3(0.95 * smoothstep(0.1, 1.05, churn), min(churn, 1.0), 1.0 - old) * force, 1.0);
    return;
  }
  float side = max(abs(vPlace.z) + (0.5 + 0.5 * bow) * torn, 0.0);
  float edge = smoothstep(1.0, 0.8, abs(vPlace.z));
  // A crisp white core in pale, ragged foam. Before a second is over it dims and holes open, and
  // soon only flecks are left.
  float holes = smoothstep(0.32, 0.8, old) * smoothstep(0.25, 0.7, 0.6 * flecks + 0.4 * clumps);
  // The thin line at the bow is broken too.
  holes = max(holes, bow * smoothstep(0.4, 0.66, 0.6 * flecks + 0.4 * fine));
  float left = (1.0 - 0.9 * holes) * (1.0 - smoothstep(0.34, 0.97, old));
  float white = smoothstep(0.12, 0.85, exp(-(5.5 + 8.0 * old) * side * side) * (1.0 + 0.6 * torn) * left);
  // A thin second line peels off to the outside.
  float outward = vPlace.z * (2.0 * vLook.z - 1.0) + 0.25 * torn;
  float peel = 0.55 * exp(-90.0 * (outward - 0.72) * (outward - 0.72)) * smoothstep(0.1, 0.35, old);
  float pale = exp(-3.0 * side * side) * (0.75 + 0.8 * torn) + peel;
  gl_FragColor = vec4(vec3(white * edge * (1.0 - 0.3 * old), clamp(pale * edge * sqrt(left), 0.0, 1.0), 0.0) * force, 1.0);
}
`;

/** Read by the surface shader. Compiled only while a source asks for it: CW_FOAM_TRAIL. */
export const FOAM_TRAIL_GLSL = /* glsl */ `
uniform sampler2D tFoamTrail;
uniform vec4 uFoamTrail; // centre x, centre z, size, on
vec3 foamTrail(vec2 xz) {
  vec2 uv = (xz - uFoamTrail.xy) / uFoamTrail.z + 0.5;
  vec2 e = min(uv, 1.0 - uv);
  return texture2D(tFoamTrail, uv).rgb * uFoamTrail.w * step(0.0, min(e.x, e.y));
}
`;
