import { N_SWELL } from "../core/params.js";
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
