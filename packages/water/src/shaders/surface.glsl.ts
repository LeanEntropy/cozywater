import { N_SWELL, WIND_WAVE_FADE, windWaveTable } from "../core/params.js";
import { MAP_DEPTH_RANGE } from "../core/waterMap.js";

/** The water map fetch, shared verbatim by the vertex shader and the CPU-vs-GPU boundary test
 * (test/parity); waterMap.ts WaterMapCPU is its CPU twin. */
export const MAP_SAMPLE_GLSL = /* glsl */ `
uniform sampler2D tMap;
uniform vec4 uMapRect;      // x0, z0, 1/sizeX, 1/sizeZ
uniform float uMapOn;
uniform float uDefaultDepth;
vec4 mapSample(vec2 xz) {
  vec2 uv = (xz - uMapRect.xy) * uMapRect.zw;
  if (uMapOn < 0.5 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0)
    return vec4(uDefaultDepth / ${MAP_DEPTH_RANGE}.0, 128.0/255.0, 128.0/255.0, 1.0);
  return texture2D(tMap, uv);
}
`;

/** The Gerstner swell (displacement + normal), shared verbatim by the vertex shader and the
 * boundary test; params.ts swellHeight() is its CPU twin. Needs uTime. */
export const SWELL_GLSL = /* glsl */ `
#define N_SWELL ${N_SWELL}
uniform vec4 uWaveA[N_SWELL];
uniform vec4 uWaveB[N_SWELL];
vec3 swellDisp(vec2 xz, float amp, float camD, inout vec3 n) {
  vec3 disp = vec3(0.0);
  for (int i = 0; i < N_SWELL; i++) {
    vec4 a = uWaveA[i];
    vec4 b = uWaveB[i];
    float k = a.z;
    float L = 6.2831853 / k;
    float fade = 1.0 - smoothstep(L * 25.0, L * 50.0, camD);
    float A = a.w * amp * fade;
    float th = k * dot(a.xy, xz) - b.x * uTime + b.y;
    float c = cos(th);
    float s = sin(th);
    float Q = b.z;
    disp.x += Q * A * a.x * c;
    disp.z += Q * A * a.y * c;
    disp.y += A * s;
    n.x -= a.x * k * A * c;
    n.z -= a.y * k * A * c;
    n.y -= Q * k * A * s;
  }
  return disp;
}
`;

const f = (v: number) => v.toFixed(7);
/** The wind waves (height and slope), shared verbatim by both stages of the surface shader and
 * the boundary test; params.ts windWaveHeight() and windShelter() are the CPU twins. Needs
 * uTime. `spacing` is the distance between samples in metres (the grid step in the vertex
 * stage, the pixel footprint in the fragment stage): a wave too short for it fades out. */
export const WIND_WAVES_GLSL = /* glsl */ `
uniform vec4 uWindWaves;    // wind direction x, z (unit), significant amplitude (m), shelter
float windShelter(float depth) {
  return smoothstep(0.05, 0.5, depth) * mix(1.0, smoothstep(0.2, 3.0, depth), 0.5 * uWindWaves.w);
}
float windWaves(vec2 xz, float amp, float spacing, out vec2 slope) {
  float h = 0.0;
  slope = vec2(0.0);
  vec2 w = uWindWaves.xy;
${windWaveTable
  .map(
    (v) => `  {
    vec2 d = vec2(${f(v.cos)} * w.x - ${f(v.sin)} * w.y, ${f(v.sin)} * w.x + ${f(v.cos)} * w.y);
    float A = amp * ${f(v.amp)} * (1.0 - smoothstep(${f(v.length * WIND_WAVE_FADE[0])}, ${f(v.length * WIND_WAVE_FADE[1])}, spacing));
    float th = ${f(v.k)} * dot(d, xz) - ${f(v.omega)} * uTime + ${f(v.phase)};
    h += A * sin(th);
    slope += d * (${f(v.k)} * A * cos(th));
  }`,
  )
  .join("\n")}
  return h;
}
`;
