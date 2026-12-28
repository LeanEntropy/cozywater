import { SURF_HEIGHT } from "../core/surf.js";
import { MAP_DEPTH_RANGE } from "../core/waterMap.js";
import { BED_GLSL, BED_UNIFORMS_GLSL } from "./bed.js";
import { shoreline, surfGLSL } from "./swash.js";
// The unified water material.
//
// One ShaderMaterial covers the lake, the river ribbon, the fen
// (zero flow, tannin), the tunnel stretch and the sea, through uniforms only:
//
//   calm 0..1 (params.ts deriveCalm)  ripple amplitude, cat's-paw patches, reflection blur and
//                                     distortion, glitter, swell. 1 = a pure mirror.
//   water map (waterMap.ts)           R depth under the surface, GB flow direction, A sun
//                                     visibility (canopy shade). Baked once per body, CPU side.
//   depth tint                        Beer-Lambert absorption over the visible bed: clear
//                                     shallows -> teal -> deep, or tannin black for the fen.
//   flow                              two-phase flow-map advection of the ripple layers
//                                     (no stretching, works at flow 0).
//   reflection source                 planar (reflection.ts: a half-res, layer-limited mirror
//                                     render, mip-blurred by calm) or the analytic sky only.
//   night                             no switch: the sun uniforms carry the moon, the glow
//                                     uniforms carry the sea-glow wake.
//   rain                              procedural rain rings.
//   wake field (wakeField.ts)         any number of bodies (raft, later a swimmer) push
//                                     ripples, Kelvin arms and a glow trail; one fetch here.
//
// Composite the opaque scene in linear colour before adding glitter and foam.
// With no depth-stencil target, only the procedural bed is available.

import * as THREE from "three";
import {
  type CalmDerived,
  DEFAULT_LOOK,
  deriveCalm,
  N_SWELL,
  rippleMotion,
  swellUniforms,
  type WaterLook,
  type Wave,
} from "../core/params.js";
import { WALL_GLOW, type Wall, wallUniforms, wallWaveUniforms } from "../core/walls.js";
import { makeFoamTexture, makeRippleTexture } from "./textures.js";

// Keep shader constants after texture initialization for deterministic host bundles.

import { FOAM_TRAIL_GLSL } from "../shaders/foamTrail.glsl.js";
import { LAP_FOAM_GLSL } from "../shaders/lapping.glsl.js";
import { MAP_SAMPLE_GLSL, SWELL_GLSL, WIND_WAVES_GLSL } from "../shaders/surface.glsl.js";
import { WALLS_GLSL } from "../shaders/walls.glsl.js";

const interactive = /* glsl */ `
#ifdef CW_INTERACTIVE
uniform sampler2D cwPatch;
uniform vec3 cwRect;
vec4 nearField(vec2 xz){
  vec2 d=(xz-cwRect.xy)*cwRect.z;
  float f=cwRect.z>0.?1.-smoothstep(.34,.49,length(d)):0.;
  if(f<=0.)return vec4(0.);
  vec4 s=textureLod(cwPatch,d+.5,0.);
  return vec4(s.r,s.ba,1.)*f;
}
#endif
`;
const vertex = /* glsl */ `
${interactive}
uniform float uTime;
uniform float uLevel;
uniform float uSwellAmp;
uniform vec2 uSwellFade;    // depths (m) between which the swell fades in (CPU twin: waterAt)
uniform vec2 uGrid;         // surface grid: least step (m), step per metre from the camera
uniform mat4 uReflMatrix;
varying vec3 vWorld;
varying vec4 vRefl;
varying vec3 vSwellN;
varying float vDepth;
varying vec2 vXZ0;          // the undisplaced point (the per-fragment swell normal reads it)
varying vec3 vFlowSun;      // flow (unit-scaled) xy, sun visibility z: per vertex (the grid is
                            // finer than the 2-3 m map near the camera; saves a fetch per pixel)

${MAP_SAMPLE_GLSL}
${SWELL_GLSL}
${WIND_WAVES_GLSL}
${WALLS_GLSL}
#ifdef CW_SURF
#define CW_CONTROLS 1
uniform sampler2D tShore;
uniform vec4 shoreRect,shoreCycle,cwWave,cwFilm;
uniform float shoreStrength;
${surfGLSL}
#endif
void main() {
  vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
  p.y = uLevel;
  vec2 xz = p.xz;
  vXZ0 = xz;
  vec4 m = mapSample(xz);
  float depth = m.r * ${MAP_DEPTH_RANGE}.0;
  vDepth = depth;
  vFlowSun = vec3((m.gb * 255.0 - 128.0) / 127.0, m.a);
  vec3 n = vec3(0.0, 1.0, 0.0);
  // swell: fades out in shallow water and far from the camera
  float amp = uSwellAmp * smoothstep(uSwellFade.x, uSwellFade.y, depth);
  if (amp > 0.0) {
    vec3 disp = swellDisp(xz, amp, length(xz - cameraPosition.xz), n);
    p += disp;
  }
  // wind waves: real height where the grid can carry them (CPU twin: waterAt)
  float windAmp = uWindWaves.z * windShelter(depth);
  if (windAmp > 0.0) {
    vec2 ws;
    p.y += windWaves(p.xz, windAmp, max(uGrid.x, length(position.xz) * uGrid.y), ws);
    n.xz -= ws;
  }
#ifdef CW_WALLS
  Lap lap;
  vec3 lapping;
  vec4 back = wallWaves(p.xz, depth, windAmp, amp, max(uGrid.x, length(position.xz) * uGrid.y), lap, lapping);
  back.xyz += lapping;
  p.y += back.x;
  n.xz -= back.yz;
#endif
#ifdef CW_SURF
  // Travelling surf crests, height-limited by the depth (CPU twin: core/surf.ts surfWave).
  vec2 shoreV=(xz-shoreRect.xy)*shoreRect.zw;
  if(all(greaterThanEqual(shoreV,vec2(0.)))&&all(lessThanEqual(shoreV,vec2(1.)))){
    vec4 bankV=textureLod(tShore,shoreV,0.);
    p.y+=surfWave(xz,bankV.r*32.-4.,depth,bankV.a*2.-1.,${SURF_HEIGHT}*SURF_AMP*shoreStrength,shoreCycle.y).x;
  }
#endif
#ifdef CW_INTERACTIVE
  p.y += nearField(p.xz).x;
#endif
  vSwellN = n;
  vWorld = p;
  // the mirror is a plane at the water level: project the undisplaced point
  vRefl = uReflMatrix * vec4(xz.x, uLevel, xz.y, 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

/** ripple slope per unit of amplitude (the texture's RG is normalised to an RMS of 1/3) */
const RIPPLE_GAIN = "0.32";

// Compile-time variants (material.defines, setDetail):
//   WK_FRAG_SWELL  the swell's normal per fragment (crisp at any grid density), else per vertex
//   WK_SCATTER     sun scatter through the wave faces
//   WK_FOAM2       two noise fetches for the foam (lacy), else one
// The Low tier compiles none of them (the cheap variant).
const fragment = (fogChunk: string) => /* glsl */ `
${BED_UNIFORMS_GLSL}
${MAP_SAMPLE_GLSL}
uniform float wakeGain;
uniform bool showWake;
${fogChunk}
${interactive}
uniform float uTime;
${WIND_WAVES_GLSL}
uniform float uLevel;
uniform sampler2D tRipple;
${shoreline}
uniform sampler2D tContact;
uniform vec2 contactOrigin;
#ifdef CW_CONTROLS
uniform vec3 cwFoam;
#endif
uniform sampler2D tFoam;        // RGB: clusters, body, bubbles (textures.ts makeFoamTexture)
uniform sampler2D tRefl;
uniform float uReflSource;    // 1 planar, 0 analytic sky only
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uBodyLight;       // ambient light on the water body (scene hemisphere, linear)
uniform float uAbsorb;
uniform vec2 uFlow;            // world flow (m/s) when there is no flow map
uniform float uFlowSpeed;      // flow map scale (m/s)
uniform float uFlowOn;         // 0: the body is still (set for hosts; the ripple no longer branches)
uniform vec2 uWind;            // unit wind direction
uniform float uRippleScale;    // metres per ripple tile (x 2.4 the large layer, x 0.7 the fine one)
uniform vec3 uRippleSpeed;     // derived: phase speeds (m/s) large, fine, detail (params.ts rippleMotion)
uniform vec2 uRipplePeriod;    // derived: re-form periods (s) large, fine
uniform float uRipple;         // derived: ripple amplitude
uniform float uChop;           // look: the least ripple whatever the calm
uniform float uBreath;         // glass: a faint long undulation so the mirror lives
uniform float uPaws;           // derived: cat's-paw gate threshold
uniform float uReflBlur;       // derived: mip bias
uniform float uDistort;        // derived: reflection distortion
uniform float uReflection;     // look: reflection multiplier
uniform float uMirror;         // derived: mirrorBoost * glass
uniform float uShelter;        // look: glassy near the bank
uniform float uScatter;        // look: sun scatter through the wave faces
uniform highp sampler2D tShoreDepth;
uniform vec2 shoreClip;
uniform bool useDepthFoam;
uniform sampler2D tSubmerged;
#ifdef CW_BENT
uniform mat4 projectionMatrix;
#endif
#if defined(CW_TILE) || defined(CW_FOCUS)
vec2 lensSlope(vec2 p,float time){
  return textureLod(tRipple,p/6.+vec2(.024,-.019)*time,1.).rg
    +textureLod(tRipple,p/4.2+vec2(-.018,.013)*time,1.).rg-1.;
}
float poolLight(vec2 p,float time,float h){
#ifdef CW_FOCUS
  // Finite differences in metres avoid derivatives across depth breaks.
  vec2 dx=vec2(.035,0.);
  vec2 a=lensSlope(p+dx,time)-lensSlope(p-dx,time);
  vec2 b=lensSlope(p+dx.yx,time)-lensSlope(p-dx.yx,time);
  float area=determinant(mat2(1.)+mat2(a,b)*min(h,1.)*3.);
  return 1./(.14+abs(area));
#else
  vec2 q=p*1.95+.21*lensSlope(p,time);
  float a=textureLod(tRipple,q/5.2+vec2(.012,-.009)*time,0.).b;
  float b=textureLod(tRipple,q/3.9+vec2(-.021,.016)*time,0.).a;
  return 4.*exp(-39.*abs(a-b));
#endif
}
#endif

float opaqueZ(ivec2 pixel) {
  float z=texelFetch(tShoreDepth,pixel,0).r;
#ifdef USE_REVERSED_DEPTH_BUFFER
  return shoreClip.x*shoreClip.y/mix(shoreClip.x,shoreClip.y,z);
#else
  return shoreClip.x*shoreClip.y/mix(shoreClip.y,shoreClip.x,z);
#endif
}
uniform float uShoreFoam;      // look
uniform float uWakeFoam;       // look
uniform float uGlitter;        // derived * look
uniform float uShininess;      // derived
uniform vec3 uSkyZenith;       // analytic sky (fallback reflection)
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uRain;
#ifdef CW_LAMPS
uniform vec3 uLampPos[CW_LAMPS], uLampColor[CW_LAMPS];
#endif
uniform vec3 uGlowColor;
uniform float uWakeGlow;
uniform sampler2D tWake;       // the wake / interaction field
uniform vec4 uWakeRect;        // centre x, centre z, size, on
uniform float uSwellAmp;
uniform vec2 uSwellFade;
#define N_SWELL ${N_SWELL}
uniform vec4 uWaveA[N_SWELL];
uniform vec4 uWaveB[N_SWELL];
${WALLS_GLSL}
#ifdef CW_WALLS
${LAP_FOAM_GLSL}
#endif
#ifdef CW_FOAM_TRAIL
${FOAM_TRAIL_GLSL}
#endif
varying vec3 vWorld;
varying vec4 vRefl;
varying vec3 vSwellN;
varying float vDepth;
varying vec2 vXZ0;
varying vec3 vFlowSun;

float h12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 rip(vec2 uv) { return texture2D(tRipple, uv).rg * 2.0 - 1.0; }

// One ripple layer. It travels at its own phase speed (vel, m/s), is advected by the flow, and
// re-forms every "period" seconds: two phases crossfade and each restart (at zero weight) jumps
// to a fresh part of the tile, so the pattern dissolves and re-forms instead of sliding rigidly.
// The blend keeps the slope variance (two independent fields mixed would dim at mid-fade).
vec2 rippleLayer(vec2 xz, vec2 flow, float t, vec2 vel, float s, float period, float salt) {
  float c0 = t / period + salt;
  float c1 = c0 + 0.5;
  float p0 = fract(c0);
  float p1 = fract(c1);
  vec2 j0 = fract(floor(c0) * vec2(0.618, 0.414) + salt);
  vec2 j1 = fract(floor(c1) * vec2(0.618, 0.414) + salt + 0.5);
  vec2 base = xz - vel * t;
  vec2 a0 = rip((base - flow * (p0 * period)) / s + j0);
  vec2 a1 = rip((base - flow * (p1 * period)) / s + j1);
  float w = abs(1.0 - 2.0 * p0);  // 1 when phase 0 restarts -> phase 1 there
  return mix(a0, a1, w) * inversesqrt(w * w + (1.0 - w) * (1.0 - w));
}

// two ripple layers at two scales crossing at an angle, each running downwind at the phase speed
// of its wavelength (the short one slower), advected by the flow (the river's ripples run with
// the current and never stretch), each re-forming on its own cycle
vec2 rippleSlope(vec2 xz, vec2 flow, float t) {
  mat2 R = mat2(0.80, 0.60, -0.60, 0.80);
  vec2 a = rippleLayer(xz, flow, t, uWind * uRippleSpeed.x, uRippleScale * 2.4, uRipplePeriod.x, 0.0);
  vec2 b = rippleLayer(R * xz, R * flow, t, uWind * uRippleSpeed.y, uRippleScale * 0.7, uRipplePeriod.y, 0.37);
  return a + 0.65 * (b * R);
}

#ifdef WK_FRAG_SWELL
// the swell's normal at the undisplaced point (the vertex shader's sum, per fragment); a wave fades
// once it is finer than ~3 pixels (fp = the pixel's footprint on the water, m)
vec3 swellNormal(vec2 xz, float amp, float fp) {
  vec3 n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < N_SWELL; i++) {
    vec4 a = uWaveA[i];
    vec4 b = uWaveB[i];
    float k = a.z;
    float Lw = 6.2831853 / k;
    float A = a.w * amp * (1.0 - smoothstep(Lw * 0.18, Lw * 0.45, fp));
    float th = k * dot(a.xy, xz) - b.x * uTime + b.y;
    float c = cos(th);
    n.x -= a.x * k * A * c;
    n.z -= a.y * k * A * c;
    n.y -= b.z * k * A * sin(th);
  }
  return n;
}
#endif

vec3 rainRings(vec2 xz, float t) {
  vec3 s = vec3(0.0);
  for (int l = 0; l < 2; l++) {
    float fl = float(l);
    vec2 g = xz / (0.43 + fl * 0.11) + fl * vec2(0.37, 0.61);
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    // one hash per cell (centre jitter and phase derived from it): rain is ALU-bound
    float r1 = h12(id + fl * 17.0);
    float cycle = t * (0.81 + 0.45 * r1) + r1;
    vec2 shift = floor(cycle) * vec2(.618, .414);
    vec2 c = (fract(vec2(r1 * 13.7, r1 * 71.3) + shift) - 0.5) * 0.32;
    float ph = fract(cycle);
    vec2 d = f - c;
    float r = length(d);
    // Fade the trailing wave before the cell edge, including the centre jitter.
    float R = ph * 0.36;
    float env = smoothstep(0., .07, ph) * (1.0 - ph * ph) * (1.0 - smoothstep(0.27, 0.34, r));
    float x = (r - R) / 0.15;
    float bump = max(0.0, 1.0 - x * x);
    float ring = sin((r - R) * 74.0) * bump * bump;
    s.xy += d / max(r, 1e-3) * ring * env;
    s.z += abs(ring) * env;
  }
  return s;
}

// wake/interaction: one fetch from the field (wakeField.ts); RG slope, B intensity
vec4 wake(vec2 xz) {
  if (uWakeRect.w < 0.5) return vec4(0.0);
  vec2 uv = (xz - uWakeRect.xy) / uWakeRect.z + 0.5;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return vec4(0.0);
  return texture2D(tWake, uv);
}

vec3 skyAnalytic(vec3 R) {
  float h = clamp(R.y, 0.0, 1.0);
  vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(h, 0.55));
  float sd = max(dot(R, normalize(uSunDir)), 0.0);
  sky += uSunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.08);
  return sky;
}

void main() {
#ifdef WK_DEBUG_FLAT
  gl_FragColor = vec4(uDeep, 0.8);
  return;
#endif
  float t = uTime;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 L = normalize(uSunDir);

  // --- the water map: depth, flow, sun visibility
  vec4 mapped=mapSample(vWorld.xz);
 float depth=mapped.r*${MAP_DEPTH_RANGE}.;
 if(depth<.001)discard;
  vec2 flow = ((mapped.gb*255.-128.)/127.) * uFlowSpeed + uFlow;
  float sunVis = mapped.a;

  // the pixel's footprint on the water (m): what the ripple mips and the swell can still resolve
  vec2 fpv = fwidth(vWorld.xz);
  float fp = max(fpv.x, fpv.y);

  vec2 shoreUV=(vWorld.xz-shoreRect.xy)*shoreRect.zw;
  vec4 bank=bankSample(shoreUV); float sd=bank.x;
  float nearBank=1.-smoothstep(0.,shoreCycle.y,sd);
  float crest=0.;
  vec2 bankNormal=vec2(0.);
  if(nearBank>0.){
    bankNormal=bank.yz;
    // Travelling crests (core/surf.ts): the slope lights each crest, the foam marks where it breaks.
    vec4 surfAt=surfWave(vWorld.xz,sd,depth,bank.w,${SURF_HEIGHT}*SURF_AMP*shoreStrength,shoreCycle.y);
    nearBank=surfAt.w;
    crest=surfAt.z*shoreStrength;
    bankNormal*=surfAt.y;
  }
  // --- normal: swell + ripples (gated by cat's paws and the bank's shelter) + rain + wakes
  // shelter: the shallows under the bank stay glassy while the open water ripples
  float open = mix(1.0, smoothstep(0.2, 3.0, depth), uShelter);
  // cat's paws: patches of ripple the wind lays on glass (only sampled while patches exist).
  // Streaks stretched along the wind and drifting with it, shaped by warped noise at two sizes
  // (a few large, many small), feathered wide, fewer and smaller near the camera. pawShim is
  // where a paw sits on glass: the surface below turns it into a sky-coloured shimmer.
  float pawMask = 1.0;
  float pawShim = 0.0;
  if (uPaws > -0.12 && uPaws < 1.0) {
    vec2 wd = normalize(uWind + vec2(1e-4, 0.0));
    vec2 pw = vec2(dot(vWorld.xz, wd), dot(vWorld.xz, vec2(-wd.y, wd.x)));
    pw.x -= length(uWind) * t * 0.9;
    vec2 q = pw / vec2(130.0, 40.0);
#ifdef WK_FRAG_SWELL
    q += (texture2D(tRipple, pw / vec2(230.0, 95.0) + 0.37).ba - 0.5) * vec2(0.55, 0.3);
    float paw = texture2D(tRipple, q).b * 0.6 + texture2D(tRipple, q * 3.1 + 0.19).a * 0.4;
    paw = 0.5 + (paw - 0.5) * 1.7;
#else
    float paw = texture2D(tRipple, q).b;
#endif
    float thr = uPaws + 0.12 * (1.0 - smoothstep(10.0, 70.0, dist));
    pawMask = smoothstep(thr - 0.08, thr + 0.26, paw);
    pawShim = pawMask * smoothstep(-0.12, 0.15, uPaws) * step(0.001, uRipple);
  } else if (uPaws >= 1.0) {
    pawMask = 0.0;
  }
  float rippleAmt = max(uRipple * pawMask, uChop) * open;
  float amp = uBreath + rippleAmt;
  vec2 slope = vec2(0.0);
  vec2 ripRaw = vec2(0.0);       // the ripple's own slope per unit amplitude (glints ride on it)
#ifndef WK_DEBUG_NORIPPLE
  if (amp > 0.001) {
    ripRaw = rippleSlope(vWorld.xz, flow, t);
    slope = ripRaw * amp * ${RIPPLE_GAIN};
  }
#endif
  float rainE = 0.0;
  // rings are sub-pixel past ~60 m (they would alias into speckle): fade, then skip the math
  float rainK = uRain * (1.0 - smoothstep(35.0, 70.0, dist));
  if (rainK > 0.001) {
    vec3 rr = rainRings(vWorld.xz, t);
    slope += rr.xy * rainK * 0.19;
    rainE = rr.z * rainK;
  }
#ifdef WK_DEBUG_NOWAKE
  vec4 field = vec4(0.0);
#else
  vec4 field = wake(vWorld.xz)*wakeGain;
#endif
  vec3 wk=field.rgb;
#ifdef CW_FOAM_TRAIL
  vec3 ribbon=foamTrail(vWorld.xz);
  wk.z*=1.-ribbon.b;
#endif
  // Grazing flanks catch more skylight, opposite flanks face the bed.
  float facingWake=dot(wk.xy,V.xz*3.2-L.xz*2.);

#ifdef CW_INTERACTIVE
  vec4 localWave=nearField(vWorld.xz);
  facingWake*=1.-localWave.w;
  wk=mix(wk,vec3(0.,0.,field.a),localWave.w);
  // Preserve small reflected ripples while limiting tilt at the impact.
  float steep=length(localWave.yz);
  wk.xy+=localWave.yz*(2.25/(1.+steep*4.));
  wk.z+=.26*smoothstep(.12,.35,steep)*smoothstep(.006,.055,localWave.x);
#endif
  slope += wk.xy+bankNormal;
#ifdef WK_FRAG_SWELL
  // the wind waves the vertex stage raised, lit per pixel (the low tier lights them per vertex)
  float windAmp = uWindWaves.z * windShelter(depth);
  if (windAmp > 0.0) {
    vec2 ws;
    windWaves(vWorld.xz, windAmp, fp, ws);
    slope += ws;
  }
#endif
#ifdef CW_WALLS
  Lap lap;
  vec3 lapping;
  vec4 returned = wallWaves(vWorld.xz, depth, uWindWaves.z * windShelter(depth),
    uSwellAmp * smoothstep(uSwellFade.x, uSwellFade.y, depth) * 1.5, fp, lap, lapping);
#ifdef WK_FRAG_SWELL
  slope += returned.yz + lapping.yz;
#endif
  vec2 lapDetail = lapFine(vWorld.xz, lap, fp);
  slope += lapDetail;
  lapping.yz += lapDetail;
  facingWake += dot(lapping.yz, V.xz * 3.2 - L.xz * 2.0);
#endif
#ifdef WK_FRAG_SWELL
  vec3 nSw = swellNormal(vXZ0, uSwellAmp * smoothstep(uSwellFade.x, uSwellFade.y, depth) * 1.5, fp);
#else
  vec3 nSw = vSwellN;
#endif
  vec3 nS = normalize(nSw);
  vec3 n = normalize(nS + vec3(-slope.x, 0.0, -slope.y));
#ifdef CW_FINE
  // capillaries: a third direction (30 deg the other side of the wind from the fine layer) at
  // their own phase speed, carried about by the longer ripples (so they re-form with them), only
  // as strong as the wind
  vec2 fineDir = mat2(0.866, 0.5, -0.5, 0.866) * uWind;
  vec2 detail = rip((vWorld.xz - fineDir * uRippleSpeed.z * t) / 1.7 + ripRaw * 0.045);
  n=normalize(n+vec3(detail.x,0.,detail.y)*.038*min(1.,rippleAmt*2.)*(1.-smoothstep(.008,.06,fp)));
#endif
  // roughness 0..1: the ripple that is there, whether the pixel still resolves it or not (far
  // water keeps its rough look when the ripple mips have gone flat: no far-field mirror)
  float rough = clamp(rippleAmt + rainK * 0.5 + length(wk.xy) * 2.0, 0.0, 1.0);

  // --- fresnel, with roughness: at a grazing angle the facets you see lean toward you, so rough
  // water never reaches a full mirror at the horizon (the sky's reflection dims there)
  float ndv = max(dot(n, V), 0.0);
  float ndvR = min(1.0, ndv + rough * 0.14);
  float F = 0.02 + 0.98 * pow(1.0 - ndvR, 5.0);
  // glass (calm AND still here: no paw, sheltered) reads as a mirror even near the camera
  F = mix(F, 1.0, uMirror * (1.0 - 0.75 * pawMask * step(0.001, uRipple) + 0.5 * pawShim) * (1.0 - 0.6 * rough * (1.0 - 0.7 * pawShim)));
  F = clamp(F * uReflection, 0.0, 1.0);

  // --- reflection: the mirror, pushed along the view by the wave normal (reflections stretch
  // toward the viewer, hardly sideways) and blurred by the roughness
  vec3 refl;
  vec3 R = reflect(-V, n);
  if (uReflSource > 0.5) {
    vec2 ruv = vRefl.xy / vRefl.w;
    vec2 fw = normalize(-V.xz + vec2(1e-5));
    vec2 tilt = n.xz - nS.xz * 0.5;
#ifdef CW_WALLS
    // On still water the picture in it breaks up most where a ring passes. Against the wall it
    // keeps still, or the wall's own mirror image would show beside the wall.
    tilt -= lapping.yz * mix(-1.0, 1.5, smoothstep(0.1, 1.1, lap.d));
#endif
    float tSide = dot(tilt, vec2(-fw.y, fw.x));
    float tView = dot(tilt, fw);
    vec2 bend = vec2(tSide * (0.25 + 0.75 * V.y), tView) * uDistort * 0.42;
#ifdef CW_SPECTRAL
    // The derivative of the displaced coordinate spikes across a crest. Filter
    // from the flat footprint so a narrow reflection survives those crossings.
    float spread=exp2(.45*uReflBlur+rough+1.6*pawMask*uMirror);
    refl=textureGrad(tRefl,clamp(ruv+bend*.44,.002,.998),
                     dFdx(ruv)*spread,dFdy(ruv)*spread).rgb;
#else
    ruv += bend;
    ruv = clamp(ruv, 0.002, 0.998);
    refl = texture2D(tRefl, ruv, uReflBlur + 1.6 * pawMask * uMirror + 3.0 * rough).rgb;
#endif
  } else {
    refl = skyAnalytic(vec3(R.x, abs(R.y), R.z));
  }
  // a cat's paw scatters the mirror into open sky: a lighter, sky-coloured shimmer, not a hole
  // in the reflection that shows the dark body
  // (weaker far out: at a grazing angle a paw is squeezed into a thin band, and a bright one
  // reads as a silver ribbon)
  if (pawShim > 0.004)
    refl = mix(refl, mix(uSkyHorizon, uSkyZenith, 0.4), 0.3 * pawShim * (1.0 - 0.65 * smoothstep(80.0, 320.0, dist)));

  // --- the body: Beer-Lambert over the bed (path down and back, refracted view ray)
  float cosT = sqrt(1.0 - (1.0 - V.y * V.y) / 1.777);
  float path = depth / max(cosT, 0.05) + depth;
  float T = exp(-uAbsorb * path);
  float deepK = 1.0 - exp(-uAbsorb * depth * 1.4);
  vec3 body = mix(uShallow, uDeep, deepK) * uBodyLight * mix(0.55, 1.0, sunVis);
  // soft sun scatter on the body (backlit sides of swell read lighter)
  body += uSunColor * uShallow * 0.04 * max(dot(nS, L), 0.0) * sunVis;
#ifdef WK_SCATTER
  // sun through the wave faces: looking toward the sun, the faces leaning at you glow the
  // shallow colour (the life in a backlit ripple)
  if (uScatter > 0.001) {
    vec2 vh = normalize(V.xz + vec2(1e-5));
    float toSun = max(dot(vh, -normalize(L.xz + vec2(1e-5))), 0.0);
    float face = clamp(dot(n.xz, vh) * 5.0 + 0.15, 0.0, 1.0);
    body += uSunColor * uShallow * uScatter * (0.05 + 0.3 * toSun * toSun) * face * sunVis
      * smoothstep(-0.02, 0.12, L.y);
  }
#endif

  // --- sun / moon glitter: normalised Blinn-Phong on the rippled normal
  vec3 glit = vec3(0.0);
  if (uGlitter > 0.001) {
    vec3 H = normalize(L + V);
    float ndh = max(dot(n, H), 0.0);
    // where the pixel no longer resolves the ripple the lobe widens instead (a broken streak far
    // out, not a second sun disc)
    float sh = mix(uShininess, 150.0, rough * smoothstep(0.05, 0.6, fp / uRippleScale));
    float spec = min(pow(ndh, sh) * (sh + 8.0) / 70.0, 3.0) * 0.6;
    // no glitter where the water is glass (the mirror already holds the sharp disc)
    float roughG = smoothstep(0.02, 0.12, amp * 0.4 + length(wk.xy) * 0.3);
    glit = uSunColor * spec * uGlitter * roughG * sunVis * smoothstep(-0.02, 0.05, L.y);
  }

#ifdef CW_FINE
  // Broaden the GGX disc by normal variance within the pixel.
  vec3 hx=dFdx(n), hy=dFdy(n);
  float width2=.00024+.45*(dot(hx,hx)+dot(hy,hy));
  vec3 halfDir=normalize(L+V+vec3(0.,1e-6,0.));
  float nh=max(dot(n,halfDir),0.);
  float dGGX=1.+(width2-1.)*nh*nh;
  float lobe=width2/(3.14159*dGGX*dGGX);
  glit=uSunColor*uGlitter*sunVis*min(18.,.024*lobe)*smoothstep(0.,.1,L.y);
#endif
#ifdef CW_LAMPS
  // Resolve a narrow cross-view lobe and broader vertical scatter on rough water.
  vec2 across = vec2(-V.z,V.x);
  // The facets that catch a lamp are the ripple faces rising toward the viewer: their normal leans
  // away, which lifts the reflected ray toward the raised light. The live ripple slope breaks the
  // streak into glints that re-form with the ripples, not a fixed mask.
  float grain = dot(ripRaw, normalize(V.xz + vec2(1e-5)));
  float facet = mix(1.,.09+1.55*smoothstep(-.1,.17,grain),rough);
  for (int i=0; i<CW_LAMPS; i++) {
    vec3 ray = uLampPos[i] - vWorld;
    float d2 = max(.001, dot(ray,ray));
    // At grazing angles a single resolved swell normal can turn a whole
    // crest dark. Average its tilt toward the mean plane for rough water,
    // retaining fine moving facets and the real light's azimuth.
    vec3 meanRay = vec3(-V.x,V.y,-V.z);
    vec3 error = ray * inversesqrt(d2) - mix(R,meanRay,.59*rough);
    float spread = mix(.025,.18,rough);
    float offAxis = dot(ray.xz * inversesqrt(d2), across);
    float weight = facet * exp(-offAxis*offAxis*mix(320.,935.,rough) - dot(error.xz,error.xz)*mix(670.,195.,rough) - error.y*error.y/(spread*spread));
    glit += uLampColor[i] * weight * (18./(8.+d2)) * smoothstep(0.,.2,ray.y);
  }
#endif
  // --- composite (straight alpha)
  vec3 water = (1.0 - F) * (1.0 - T) * body + F * refl;
  float a = F + (1.0 - F) * (1.0 - T);
  ${BED_GLSL}
  // Droplets catch the sky above the refracted bed, including opaque beds.
  water = mix(water, uSkyHorizon, min(1., rainE * .30));
  if(sd<12.){
    float shelf=smoothstep(shoreCycle.z-.7,shoreCycle.z+.55,max(depth,sd*.41));
    vec3 tint=mix(uShallow*vec3(.55,1.28,1.08),uDeep*vec3(.8,.92,1.12),shelf)*shoreLight;
    // The bed is opaque in this renderer. Preserve its contribution even
    // where the generic water material fades alpha to zero.
    a=mix(a,1.,1.-smoothstep(1.,2.,sd));
    float clarity=smoothstep(.07,.52,V.y)*(1.-smoothstep(4.5,9.,sd));
    water=mix(water,tint,clarity*(.21+.33*shelf+.1*nearBank));
    water+=uShallow*uBodyLight*crest*.15;
    float join=(1.-smoothstep(0.,.85,sd))*(1.-smoothstep(36.,84.,dist));
    vec3 foot=mix(swashBody(uShallow),refl,.012+.18*pow(1.-clamp(V.y,0.,1.),4.));
#ifdef CW_SAND
    water=mix(water,foot,join*.12);
#else
    water=mix(water,foot,join*.89);
#endif
  }
#ifdef CW_WALLS
  // Light comes through the thin crest of a wave returning off a wall.
  water += uShallow * uBodyLight * ${WALL_GLOW} * min(1.0, returned.w * 1.5);
#endif
  float shore = smoothstep(0.0, 0.15, depth);
  // wake: a faint lift by day, the sea-glow at night
  vec3 glow = vec3(0.0);
  if (uWakeGlow > 0.0) {
    // sparks in the churn, not a lit sheet: two noise taps multiplied, the field only gates them
    float gA = texture2D(tRipple, vWorld.xz / 1.3 + t * 0.05).a;
    float gB = texture2D(tRipple, vWorld.xz / 0.47 - t * 0.03).b;
    glow = uGlowColor * min(wk.z, 1.0) * uWakeGlow * (0.03 + 0.4 * smoothstep(0.42, 0.8, gA * 0.55 + gB * 0.45));
  }
#ifdef CW_INTERACTIVE
  // Approximate light convergence under a curved surface. The raised
  // wave focuses light toward the sun-facing flank, the trough spreads it.
  float focus=localWave.x*11.-dot(localWave.yz,L.xz)*3.2;
#ifdef CW_SPECTRAL
  // Steeper ripples catch the sky even where the flat surface transmits the bed.
  float facing=dot(localWave.yz,V.xz);
  float breakup=texture2D(tRipple,vWorld.xz/1.65+t*.012).b;
  // Only a narrow strip on the sky-facing flank catches a highlight.
  float band=abs(localWave.x);
  float edge=.00125+fwidth(band);
  float catchLight=smoothstep(.004,.033,facing)*smoothstep(.18,.67,breakup)
                   *(1.-smoothstep(0.,edge,band));
  water=mix(water,uSkyHorizon,catchLight*.84);
#endif
  water*=1.+focus/(1.+abs(focus)*1.65)*(.55+.45*sunVis);
#endif
  water*=1.+facingWake/(1.+abs(facingWake)*1.65);
  water += glit + glow;
  a = clamp(a + dot(glit + glow, vec3(0.33)), 0.0, 1.0) * (sd<12.?1.:shore);

  // --- foam: the wake (stern wash, bow arms, the hull's contact line, rocks), the lapping shore,
  // riffles where fast water runs shallow. Soft and broken by noise: it dissolves, never a line.
  float foamFar = 1.0 - smoothstep(70.0, 170.0, dist);
  // Foam the breaking waves leave and the water carries (core/foamMap.ts). Where it is on, it
  // replaces the standing line at the waterline and the bubbles lit in place by each crest.
  vec2 torn=vec2(0.,1.);
  if(foamRect.w>0.&&sd<shoreCycle.y&&dist<95.){
    float known;
    vec4 m=carriedFoam(vWorld.xz,known);
    float d=mix(min(1.,crest),m.r+m.g*(1.-m.r),known)*(1.-smoothstep(30.,95.,dist));
    if(d>.01)torn=foamLace(tFoam,vWorld.xz-m.ba,dFdx(vWorld.xz),dFdy(vWorld.xz),d);
    torn.x*=foamRect.w*smoothstep(0.,.02,depth);
  }
  float lit=1.-foamRect.w;
  float lip=lit*(1.-smoothstep(0.,.25+.42*crest,sd));
  vec2 contactUV=(vWorld.xz-contactOrigin)/64.;
  float edgeDist=max(abs(contactUV.x-.5),abs(contactUV.y-.5));
  float contact=0.;
  if(edgeDist<.5) contact=texture2D(tContact,contactUV).r*(1.-smoothstep(.38,.49,edgeDist));
  if(useDepthFoam && shoreClip.x>0. && dist<55.){
    float gap=opaqueGap;
    // At the tideline the depth buffer sees the sand itself. Fade that
    // proxy out over the shelf, leaving explicit obstacle rings intact.
    float objectMask=max(smoothstep(.3,.9,sd),smoothstep(.035,.12,depth));
    // Further out a flat beach is still close under the surface. Only something that stands
    // clear of the mapped bed is an object: the bed itself never foams, whatever the view.
    float below=gap*max(V.y,.01)*dist*gl_FragCoord.w;
    objectMask*=smoothstep(.06,.16,depth+vWorld.y-uLevel-below);
    contact=max(contact,objectMask*.68*step(-.002,gap)*(1.-smoothstep(.015,.28,gap))*(1.-smoothstep(35.,55.,dist)));
  }
  float shoreBand=shoreStrength*max(lip*(.19+.31*nearBank),lit*crest*.65)*(1.-smoothstep(24.,85.,dist));

  float spd = length(flow);
  float riffle = smoothstep(0.35, 1.0, spd) * (1.0 - smoothstep(0.12, 0.9, depth));
  float wakeF = wk.z * uWakeFoam+contact*(.85+.17*sin(dot(vWorld.xz,vec2(1.72,1.16))+6.283*shoreCycle.x)+.1*crest);
  #ifdef CW_CONTROLS
  shoreBand*=cwFoam.x;
  wakeF*=cwFoam.z;
  riffle*=cwFoam.z;
#endif
  // Whitewater on the breaking crests: caused by the waves, not the waterline foam setting.
  float surge=lit*crest*1.3*(1.-smoothstep(24.,85.,dist));
#ifdef CW_CONTROLS
  surge*=cwFoam.x;
#endif
#ifdef CW_WALLS
  // The crest that leaves a wall breaks along its top while it is steep.
  float spill=smoothstep(.06,.55,returned.w)*(1.-smoothstep(40.,85.,dist));
#ifdef CW_CONTROLS
  spill*=cwFoam.z;
#endif
  surge=max(surge,spill);
#endif
  float foamNeed = (shoreBand * uShoreFoam + riffle + wakeF + surge) * foamFar;
  // cozywater:foam
  if (foamNeed > 0.004) {
    vec2 fuv = vWorld.xz / 1.9 - flow * t * 0.35 + uWind * t * 0.03;
    vec3 sampleFoam = texture2D(tFoam, fuv).rgb;
    vec2 fm = sampleFoam.rg;
    float bubbles = sampleFoam.b;
#ifdef WK_FOAM2
    vec3 fineFoam = texture2D(tFoam, fuv * 2.3 + vec2(0.37, t * 0.015)).rgb;
    fm = fm * 0.6 + fineFoam.gr * 0.4;
    bubbles = max(bubbles, fineFoam.b * .78);
#endif
    // erosion: thick foam shows its body, thin foam only scattered bubbles, none at 0
    float amt = clamp(wakeF + shoreBand * uShoreFoam * 0.8 + riffle * 0.8 + surge * 0.8, 0.0, 1.0);
    float localFoam = smoothstep(0.,.06,wakeF);
    float body = mix(fm.g, sampleFoam.g, localFoam);
    amt*=mix(1.,.42+.75*body,smoothstep(0.,.4,shoreBand+contact+surge));
    #ifdef CW_CONTROLS
    amt=pow(max(amt,.00001),cwFoam.y);
#endif
    float pat = mix(fm.r, max(fm.r, fm.g), smoothstep(0.35, 0.9, amt));
    // Use smaller bubbles in the moving contact band.
    pat = mix(pat, bubbles * (.55 + .37 * sampleFoam.g), localFoam);
    float foamK = smoothstep(0.88 - amt * 1.3, 1.26 - amt * 1.3, pat) * smoothstep(0.02, 0.1, amt);
    foamK = clamp(foamK * (0.5 + 0.35 * body), 0.0, 0.8) * foamFar;
    // Keep the advancing film dominant. Riffles thin over deeper water,
    // while the contact and wake masks retain their own falloff.
    float fringe = max(max(lip, surge), .68 * (1. - smoothstep(.04, .52, depth)));
    foamK *= mix(.18 + .82 * fringe, 1., localFoam);
    vec3 foamCol = (uBodyLight * 0.95 + uSunColor * max(L.y, 0.0) * 0.22 * sunVis) * vec3(0.95, 0.97, 1.0);
    foamCol=mix(foamCol,shoreLight,smoothstep(0.,.2,contact+shoreBand+surge));
    water = mix(water, foamCol * max(a, foamK), foamK);
    a = max(a, foamK * smoothstep(0.0, 0.03, depth));
  }
#ifdef CW_WALLS
  vec3 laps = lapFoam(vWorld.xz, lap, fp);
#ifdef CW_CONTROLS
  laps.xy *= cwFoam.z;
#endif
  water *= 1.0 - 0.36 * laps.z;
  // A crest gathers light on the side that faces the sun and a trough spreads it.
  float lapFocus = lapping.x * 9.0 - dot(lapping.yz, normalize(L.xz + vec2(1e-5))) * 2.4;
  water *= 1.0 + lapFocus / (1.0 + abs(lapFocus) * 1.65);
  // Foam in still water takes the brightness of the light but keeps the cool tint of the water.
  float lapLight = dot(uBodyLight * 0.95 + uSunColor * max(L.y, 0.0) * 0.22 * sunVis,
    vec3(0.2126, 0.7152, 0.0722));
  water = mix(water, lapLight * mix(uShallow, vec3(0.8, 1.0, 1.0), 0.65), 0.85 * laps.x);
  water = mix(water, lapLight * vec3(0.93, 1.0, 1.0), laps.y);
#endif
#ifdef CW_FOAM_TRAIL
#ifdef CW_CONTROLS
  ribbon.xy*=cwFoam.z;
#endif
  ribbon.xy*=foamFar;
  float ribbonLight = dot(uBodyLight * 0.95 + uSunColor * max(L.y, 0.0) * 0.22 * sunVis,
    vec3(0.2126, 0.7152, 0.0722));
  water = mix(water, ribbonLight * mix(uShallow, vec3(0.8, 1.0, 1.0), 0.45) * a, 0.62 * ribbon.y);
  water = mix(water, ribbonLight * vec3(0.96, 1.0, 1.0) * a, 0.94 * ribbon.x);
#endif
  // Where the sheet thins over the sand only the foam itself stays opaque.
  float film=1.;
#ifdef CW_SAND
  film=smoothstep(0.,.18,depth);
#endif
  film=torn.x+(1.-torn.x)*film;
  water=mix(water,foamLight(sunVis)*torn.y*a,torn.x/max(film,1e-4));
  // cozywater:beforeColor
  vec3 col = water / max(a, 1e-3);
  col = mix(col, water, step(a, 1e-3));

  float fogF = extinction(dist,vWorld.y,uFogDensity);
  col = mix(col, airLight(uFogColor,-V,L), fogF);
  a = mix(a, 1.0, fogF * shore);

  // swimming later: the camera under the surface sees the deep colour (Snell window TBD)
  if (!gl_FrontFacing) { col = uDeep * uBodyLight; a = 1.0; }

  // cozywater:afterColor
 if(showWake)col=vec3(abs(wk.xy),wk.z);
#ifdef CW_SAND
 // Only hosts with a continuous bank mesh can reveal real sand.
 gl_FragColor=vec4(col,film);
#else
 gl_FragColor=vec4(col,1.);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** the shader variant. "full": per-fragment swell normals, sun scatter, two-fetch foam;
 * "low" (the Intel tier): none of them (the swell's normal per vertex, one foam fetch). */
export type WaterDetail = "full" | "low";

const lin = (hex: string): THREE.Color => new THREE.Color(hex); // ColorManagement: sRGB hex -> linear

export interface WaterEnv {
  sunDir: THREE.Vector3;
  /** linear radiance of the sun or moon (colour x intensity) */
  sunColor: THREE.Color;
  bodyLight: THREE.Color;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
}

export class WaterMaterial extends THREE.ShaderMaterial {
  readonly look: WaterLook = { ...DEFAULT_LOOK };
  derived: CalmDerived = deriveCalm(DEFAULT_LOOK.calm);
  private readonly rippleTex: THREE.DataTexture;
  private readonly foamTex: THREE.DataTexture;

  /** anisotropy of the ripple texture: 1 is cheapest on an iGPU (mips do the far fade) */
  constructor(
    fogChunk = `
float extinction(float d,float y,float k){return 1.-exp(-d*d*k*k);}
vec3 airLight(vec3 fog,vec3 viewDir,vec3 lightDir){return fog;}`,
    anisotropy = 1,
  ) {
    const sw = swellUniforms();
    const ripple = makeRippleTexture(anisotropy);
    const foam = makeFoamTexture();
    super({
      name: "WaterKit",
      vertexShader: vertex,
      fragmentShader: fragment(fogChunk),
      transparent: true,
      depthWrite: true,
      side: THREE.FrontSide,
      uniforms: {
        uTime: { value: 0 },
        uLevel: { value: 0 },
        uSwellAmp: { value: 0 },
        uSwellFade: { value: new THREE.Vector2(1.5, 8) },
        uWaveA: { value: sw.a },
        uWaveB: { value: sw.b },
        uWindWaves: { value: new THREE.Vector4(1, 0, 0, 0) },
        uWallOn: { value: 1 },
        uWallBeat: { value: 0 },
        uWalls: { value: [] },
        uWallSpan: { value: [] },
        uWallEdges: { value: [] },
        uWallWaves: { value: [] },
        uWallPhase: { value: [] },
        uWallFlanks: { value: [] },
        uWallLaps: { value: [] },
        uWallOvals: { value: [] },
        uGrid: { value: new THREE.Vector2(0.2, 0.0327) },
        uReflMatrix: { value: new THREE.Matrix4() },
        tMap: { value: null },
        uMapRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uMapOn: { value: 0 },
        uDefaultDepth: { value: 40 },
        tRipple: { value: ripple },
        tFoam: { value: foam },
        tRefl: { value: null },
        uReflSource: { value: 0 },
        uDeep: { value: new THREE.Color() },
        uShallow: { value: new THREE.Color() },
        uBodyLight: { value: new THREE.Color(1, 1, 1) },
        uAbsorb: { value: 0.45 },
        uFlow: { value: new THREE.Vector2() },
        uFlowSpeed: { value: 0 },
        uFlowOn: { value: 0 },
        uWind: { value: new THREE.Vector2(1, 0) },
        uRippleScale: { value: 3.5 },
        uRippleSpeed: { value: new THREE.Vector3(0.74, 0.4, 0.34) },
        uRipplePeriod: { value: new THREE.Vector2(2.4, 1.3) },
        uRipple: { value: 0.5 },
        uChop: { value: 0 },
        uShelter: { value: 0 },
        uScatter: { value: 0 },
        uShoreFoam: { value: 0 },
        uWakeFoam: { value: 0 },
        uBreath: { value: 0.025 },
        uPaws: { value: 0 },
        uReflBlur: { value: 1 },
        uDistort: { value: 1 },
        uReflection: { value: 1 },
        uMirror: { value: 0 },
        uGlitter: { value: 1 },
        uShininess: { value: 400 },
        uSunDir: { value: new THREE.Vector3(0, 0.3, -1).normalize() },
        uSunColor: { value: new THREE.Color(3, 2.6, 2.2) },
        uSkyZenith: { value: new THREE.Color(0.2, 0.35, 0.7) },
        uSkyHorizon: { value: new THREE.Color(0.7, 0.75, 0.8) },
        uFogColor: { value: new THREE.Color(0.7, 0.75, 0.8) },
        uFogDensity: { value: 0.001 },
        uRain: { value: 0 },
        uGlowColor: { value: new THREE.Color() },
        uWakeGlow: { value: 0 },
        tWake: { value: null },
        uWakeRect: { value: new THREE.Vector4(0, 0, 64, 0) },
        tFoamTrail: { value: null },
        uFoamTrail: { value: new THREE.Vector4(0, 0, 64, 0) },
      },
    });
    this.rippleTex = ripple;
    this.foamTex = foam;
    this.setLook(DEFAULT_LOOK);
  }

  private u<T>(name: string): { value: T } {
    const e = this.uniforms[name];
    if (!e) throw new Error(`water uniform ${name} missing`);
    return e as { value: T };
  }

  /** Apply a (possibly blended) look. Cheap: call every frame while blending. */
  setLook(look: Partial<WaterLook>): void {
    Object.assign(this.look, look);
    const k = this.look;
    const d = deriveCalm(k.calm);
    this.derived = d;
    this.u<THREE.Color>("uDeep").value.copy(lin(k.deep));
    this.u<THREE.Color>("uShallow").value.copy(lin(k.shallow));
    this.u<THREE.Color>("uGlowColor").value.copy(lin(k.glowColor));
    this.u<number>("uAbsorb").value = k.absorb;
    const fr = THREE.MathUtils.degToRad(k.flowDirDeg);
    this.u<number>("uFlowSpeed").value = k.flowSpeed;
    this.u<number>("uFlowOn").value = k.flowSpeed > 1e-3 ? 1 : 0;
    // a body with a flow map takes its direction from the map; flowDirDeg is for map-less bodies
    this.u<THREE.Vector2>("uFlow")
      .value.set(Math.cos(fr), Math.sin(fr))
      .multiplyScalar(this.u<number>("uMapOn").value > 0.5 ? 0 : k.flowSpeed);
    const wr = THREE.MathUtils.degToRad(k.windDirDeg);
    this.u<THREE.Vector2>("uWind").value.set(Math.cos(wr), Math.sin(wr));
    this.u<number>("uRippleScale").value = 3.5 * k.rippleScale;
    const motion = rippleMotion(k.rippleScale);
    this.u<THREE.Vector3>("uRippleSpeed").value.set(...motion.speed);
    this.u<THREE.Vector2>("uRipplePeriod").value.set(...motion.period);
    this.u<number>("uRipple").value = d.ripple;
    this.u<number>("uPaws").value = d.paws;
    this.u<number>("uReflBlur").value = d.blur;
    this.u<number>("uDistort").value = d.distort;
    this.u<number>("uReflection").value = k.reflection;
    this.u<number>("uMirror").value = k.mirrorBoost * d.glass;
    this.u<number>("uGlitter").value = d.glitter * k.glitter;
    this.u<number>("uShininess").value = d.shininess;
    this.u<number>("uSwellAmp").value = d.swell * k.swell;
    this.u<number>("uRain").value = k.rain;
    this.u<number>("uWakeGlow").value = k.wakeGlow;
    this.u<number>("uChop").value = k.chop;
    this.u<number>("uShelter").value = k.shelter;
    this.u<number>("uScatter").value = k.scatter;
    this.u<number>("uShoreFoam").value = k.shoreFoam;
    this.u<number>("uWakeFoam").value = k.wakeFoam;
    this.u<THREE.Vector2>("uSwellFade").value.set(k.swellDepth * 0.1875, k.swellDepth);
  }

  /** the body's own wave set (the default is the kit's SWELL). */
  setWaves(waves: readonly Wave[]): void {
    const sw = swellUniforms(waves);
    const a = this.u<THREE.Vector4[]>("uWaveA").value;
    const b = this.u<THREE.Vector4[]>("uWaveB").value;
    for (let i = 0; i < N_SWELL; i++) {
      a[i]?.copy(sw.a[i] as THREE.Vector4);
      b[i]?.copy(sw.b[i] as THREE.Vector4);
    }
  }

  /** the live wind waves: significant amplitude (m), wind direction, bank shelter. */
  setWindWaves(amp: number, dirDeg: number, shelter: number): void {
    const r = THREE.MathUtils.degToRad(dirDeg);
    this.u<THREE.Vector4>("uWindWaves").value.set(Math.cos(r), Math.sin(r), amp, shelter);
  }
  /** the walls that send waves back; a recompile when their number or that of their sides changes. */
  setWalls(walls: Iterable<Wall>): void {
    const { spans, edges, ovals } = wallUniforms(walls);
    this.u<THREE.Vector2[]>("uWallSpan").value = spans;
    this.u<THREE.Vector4[]>("uWallOvals").value = ovals;
    this.u<THREE.Vector4[]>("uWallEdges").value = edges;
    const { CW_WALLS, CW_WALL_EDGES, ...defines } = this.defines;
    if ((CW_WALLS ?? 0) === spans.length && (CW_WALL_EDGES ?? 0) === edges.length) return;
    if (spans.length)
      Object.assign(defines, { CW_WALLS: spans.length, CW_WALL_EDGES: edges.length });
    this.defines = defines;
    this.needsUpdate = true;
  }
  /** the foam trail's map (undefined: none, and nothing of it is compiled). */
  setFoamTrail(map?: {
    target: { texture: THREE.Texture };
    geometry: { window: THREE.Vector4 };
  }): void {
    const { CW_FOAM_TRAIL, ...defines } = this.defines;
    if (map) {
      this.u<THREE.Texture | null>("tFoamTrail").value = map.target.texture;
      this.u<THREE.Vector4>("uFoamTrail").value = map.geometry.window;
      Object.assign(defines, { CW_FOAM_TRAIL: 1 });
    } else if (!CW_FOAM_TRAIL) return;
    this.defines = defines;
    this.needsUpdate = true;
  }
  /** the waves of the frame that meet the walls. */
  setWallWaves(walls: Iterable<Wall>, t: number, dirDeg: number, cycles: number): void {
    this.u<number>("uWallBeat").value = cycles;
    const { circles, laps, waves, phases, flanks } = wallWaveUniforms(walls, t, dirDeg);
    this.u<THREE.Vector4[]>("uWalls").value = circles;
    this.u<THREE.Vector4[]>("uWallLaps").value = laps;
    this.u<THREE.Vector4[]>("uWallWaves").value = waves;
    this.u<THREE.Vector2[]>("uWallPhase").value = phases;
    this.u<THREE.Vector4[]>("uWallFlanks").value = flanks;
  }
  /** the surface grid's spacing (grid.ts surfaceGrid stores it on the geometry). */
  setGrid(geometry: THREE.BufferGeometry): void {
    this.u<THREE.Vector2>("uGrid").value.fromArray(geometry.userData.spacing as [number, number]);
  }

  /** the shader variant (a recompile when it changes). */
  setDetail(d: WaterDetail): void {
    if (d === this.detail) return;
    this.detail = d;
    const defines = { ...this.defines };
    for (const name of ["WK_FRAG_SWELL", "WK_SCATTER", "WK_FOAM2"]) {
      if (d === "full") defines[name] = 1;
      else delete defines[name];
    }
    this.defines = defines;
    this.needsUpdate = true;
  }
  detail: WaterDetail = "low";

  setEnv(env: WaterEnv): void {
    this.u<THREE.Vector3>("uSunDir").value.copy(env.sunDir).normalize();
    this.u<THREE.Color>("uSunColor").value.copy(env.sunColor);
    this.u<THREE.Color>("uBodyLight").value.copy(env.bodyLight);
    this.u<THREE.Color>("uSkyZenith").value.copy(env.skyZenith);
    this.u<THREE.Color>("uSkyHorizon").value.copy(env.skyHorizon);
    this.u<THREE.Color>("uFogColor").value.copy(env.fogColor);
    this.u<number>("uFogDensity").value = env.fogDensity;
  }

  setMap(
    map: THREE.Texture | null,
    rect?: { x0: number; z0: number; sizeX: number; sizeZ: number },
  ): void {
    this.u<THREE.Texture | null>("tMap").value = map;
    this.u<number>("uMapOn").value = map ? 1 : 0;
    if (rect)
      this.u<THREE.Vector4>("uMapRect").value.set(rect.x0, rect.z0, 1 / rect.sizeX, 1 / rect.sizeZ);
    this.setLook({});
  }

  setReflection(tex: THREE.Texture | null, matrix?: THREE.Matrix4): void {
    this.u<THREE.Texture | null>("tRefl").value = tex;
    this.u<number>("uReflSource").value = tex ? 1 : 0;
    if (matrix) this.u<THREE.Matrix4>("uReflMatrix").value.copy(matrix);
  }

  /** the wake / interaction field this body reads (null: none) */
  setWakeField(tex: THREE.Texture | null, rect?: THREE.Vector4): void {
    this.u<THREE.Texture | null>("tWake").value = tex;
    const r = this.u<THREE.Vector4>("uWakeRect").value;
    if (rect) r.copy(rect);
    r.w = tex ? 1 : 0;
  }

  set level(y: number) {
    this.u<number>("uLevel").value = y;
  }
  get level(): number {
    return this.u<number>("uLevel").value;
  }
  set time(t: number) {
    this.u<number>("uTime").value = t;
  }
  set defaultDepth(d: number) {
    this.u<number>("uDefaultDepth").value = d;
  }

  override dispose(): void {
    this.rippleTex.dispose();
    this.foamTex.dispose();
    super.dispose();
  }
}
