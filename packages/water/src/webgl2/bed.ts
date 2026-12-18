// Procedural sand, gravel and cobbles with refracted parallax and caustics.

import * as THREE from "three";

export interface WaterBed {
  /** 0..1 how much of the painted bed replaces the see-through terrain. */
  on: number;
  /** Metres per tile of the painted bed. */
  tileM: number;
  /** Multiplies the painted bed (sRGB hex), then `add` is added (display space, as painted). */
  tint: string;
  add: string;
  /** Brightness of the lit bed. */
  gain: number;
  /** Scales the body's absorption for the bed (lower = clearer water over the bed). */
  absorbMul: number;
  /** Least transmission when looking steeply down, at the margins and in the channel. */
  floorMargin: number;
  floorChannel: number;
  /** Depth (m) where the margin ends and the channel begins; the floors fade out past 3x. */
  channelM: number;
  /** 0..1 gravel bars: patches at the margins that read shallower. */
  gravel: number;
  /** Caustic line brightness (0 = none; Low tier forces 0). */
  caustics: number;
  /** Ripple refraction of the bed (m of shift per unit slope per m of depth). */
  refract: number;
  /** Depths (m) between which the painted bed fades in from the real waterline terrain. */
  edgeLoM: number;
  edgeHiM: number;
}

export const DEFAULT_BED: WaterBed = {
  on: 0,
  tileM: 11,
  tint: "#d4bf7d",
  add: "#001e18",
  gain: 1,
  absorbMul: 1,
  floorMargin: 0.57,
  floorChannel: 0.09,
  channelM: 2.2,
  gravel: 0.76,
  caustics: 0.5,
  refract: 0.5,
  edgeLoM: 0.05,
  edgeHiM: 0.45,
};

export const BED_NUM_KEYS = [
  "on",
  "tileM",
  "gain",
  "absorbMul",
  "floorMargin",
  "floorChannel",
  "channelM",
  "gravel",
  "caustics",
  "refract",
  "edgeLoM",
  "edgeHiM",
] as const;

const cA = new THREE.Color();
const cB = new THREE.Color();

/** Weighted blend of two beds (t = weight of b). A bed that is off contributes its `on` only. */
export function blendBed(a: WaterBed, b: WaterBed, t: number): WaterBed {
  if (a.on <= 0) return { ...b, on: b.on * t };
  if (b.on <= 0) return { ...a, on: a.on * (1 - t) };
  const out = { ...b };
  for (const k of BED_NUM_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  out.tint = `#${cA.set(a.tint).lerp(cB.set(b.tint), t).getHexString()}`;
  out.add = `#${cA.set(a.add).lerp(cB.set(b.add), t).getHexString()}`;
  return out;
}

/** The painted bed tile: sand, gravel and shaded cobbles, tileable. */
export function bedTexture(): THREE.Texture {
  const N = 1024;
  const canvas =
    typeof document === "undefined" ? new OffscreenCanvas(N, N) : document.createElement("canvas");
  canvas.width = canvas.height = N;
  // One-time texture bake. Keep overlapping gradients stable across fresh
  // loads before the renderer uploads the tile for a fixed-clock replay.
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("water bed: no 2d canvas");
  let seed = 128;
  const random = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  ctx.fillStyle = "#a48953";
  ctx.fillRect(0, 0, N, N);
  for (let i = 0; i < 13500; i++) {
    const x = random() * N;
    const y = random() * N;
    const radius = i < 13000 ? 1 + random() * 6 : 7 + random() ** 3 * 46;
    const shade = 21 + random() * 31;
    const aspect = 0.55 + random() * 0.42;
    for (const dx of [0, x < N / 2 ? N : -N]) {
      for (const dy of [0, y < N / 2 ? N : -N]) {
        if (Math.abs(x + dx - N / 2) > N / 2 + radius || Math.abs(y + dy - N / 2) > N / 2 + radius)
          continue;
        ctx.save();
        ctx.translate(x + dx, y + dy);
        ctx.rotate(Math.sin(x * 18 + y * 3) * 0.85);
        ctx.scale(1, aspect);
        const g = ctx.createRadialGradient(radius * 0.3, -radius * 0.4, 0, 0, 0, radius);
        g.addColorStop(0, `hsl(42,29%,${shade + 29}%)`);
        g.addColorStop(0.73, `hsl(34,21%,${shade}%)`);
        g.addColorStop(1, "#372f23");
        ctx.fillStyle = g;
        ctx.beginPath();
        for (let j = 0; j < 12; j++) {
          const a = (j * Math.PI) / 6,
            r = radius * (0.9 + 0.07 * Math.sin(3 * a + x) + 0.03 * Math.cos(5 * a + y));
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace; // sampled linear
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;

  return map;
}

export const BED_UNIFORMS_GLSL = /* glsl */ `
uniform sampler2D tBed;
uniform float uBedOn;
uniform vec4 uBedA;      // 1/tileM, gain, absorbMul, gravel
uniform vec4 uBedB;      // floorMargin, floorChannel, channelM, caustics
// Both sources use exactly the same two-way optical path and depth cutoff.
float submergedVisibility(float metres, float cosT, float extinctionRate) {
  float path = metres * (1. + 1./max(cosT,.05));
  return exp(-extinctionRate*path)*(1.-smoothstep(.65,1.5,metres));
}
uniform vec3 uBedC;      // refract, edgeLo, edgeHi
uniform vec3 uBedTint;
uniform vec3 uBedAdd;
`;

/** Injected right after the kit's alpha line: `water` is premultiplied by `a`. Needs depth, T, F,
 *  body, refl, n, V, L, sunVis, dist, t (all kit locals). */
export const BED_GLSL = /* glsl */ `
  // Foam always uses the original ray, never the refracted neighbour.
  float surfaceZ = 1./gl_FragCoord.w;
  float opaqueGap = 1e6;
  if (shoreClip.x > 0. && dist < 60. && (uBedOn > 0.001 || useDepthFoam))
    opaqueGap = opaqueZ(ivec2(gl_FragCoord.xy))-surfaceZ;
  if (uBedOn > 0.001) {
    // Reconstruct metres below the displaced surface along the camera ray.
    // Offset the lookup by the moving normal, rejecting above-water silhouettes.
    float hit = depth;
    vec2 receiver=vWorld.xz-V.xz*depth/max(.3,V.y);
    float sceneWeight = 0.;
    vec3 sceneLit = vec3(0.);
    if (shoreClip.x > 0. && dist < 60.) {
      ivec2 pixel = ivec2(gl_FragCoord.xy);
      float vertical = max(V.y,.01)*dist/surfaceZ;
      float gap = opaqueGap*vertical;
#ifdef CW_SPECTRAL
      if (gap >= -.003 && gap < min(depth,2.5)) {
#else
      if (gap >= -.003 && gap < min(depth,1.5)) {
#endif
#ifdef CW_BENT
        // Project a Snell ray to the local horizontal receiver. Dampen
        // parallax where the screen cannot supply the hidden background.
        vec3 ray=refract(-V,n,.75);
        vec3 delta=ray/max(.2,-ray.y)+V/max(.2,V.y);
        vec3 flatRay=refract(-V,vec3(0.,1.,0.),.75);
        vec3 wobble=ray/max(.2,-ray.y)-flatRay/max(.2,-flatRay.y);
        receiver=vWorld.xz-V.xz*gap/max(.01,V.y);
        vec3 candidate=vec3(receiver.x,vWorld.y-gap,receiver.y)+(delta*.055+wobble*1.65)*gap;
        vec4 clip=projectionMatrix*viewMatrix*vec4(candidate,1.);
        vec2 uv=.5+.5*clip.xy/max(.001,clip.w);
        ivec2 size=textureSize(tShoreDepth,0);
        ivec2 sampleAt=ivec2(uv*vec2(size));
        if(all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
          vec3 fromEye=(candidate-cameraPosition)*opaqueZ(sampleAt)/clip.w;
          float below=vWorld.y-cameraPosition.y-fromEye.y;
          if(below>0. && below<depth && abs(below-gap)<.28){
            pixel=sampleAt;
            gap=below;
            receiver=cameraPosition.xz+fromEye.xz;
          }
        }
#else
        vec2 tilt = (viewMatrix * vec4(n.x,0.,n.z,0.)).xy;
        ivec2 size = textureSize(tShoreDepth,0);
        vec2 shift = clamp(tilt*uBedC.x*float(size.y)*max(gap,0.)/surfaceZ,vec2(-5.),vec2(5.));
        ivec2 offset = clamp(ivec2(gl_FragCoord.xy+shift),ivec2(0),size-1);
        // A subpixel shift often lands in the original texel. Never borrow
        // an above-water silhouette or a sample behind the mapped bed.
        if (any(notEqual(pixel,offset))) {
          float bent = (opaqueZ(offset)-surfaceZ)*vertical;
          if (bent >= 0. && bent < depth && abs(bent-gap)<.25) {
            gap = bent;
            pixel = offset;
          }
        }
        receiver=vWorld.xz-V.xz*gap/max(.01,V.y);
#endif
        // Fade into the procedural texture at the mapped terrain and at distance.
        sceneWeight = smoothstep(0.,.08,depth-gap)*(1.-smoothstep(45.,60.,dist));
        hit = mix(depth,max(0.,gap),sceneWeight);
        sceneLit = texelFetch(tSubmerged,pixel,0).rgb;
      }
    }
    float bedK = uBedOn * max(sceneWeight,smoothstep(uBedC.y,uBedC.z,depth));
    if (bedK > 0.001) {
      float bedT = submergedVisibility(hit,cosT,uAbsorb*uBedA.z);
      float bedD = min(depth, 2.5);
      vec2 bedXZ = vWorld.xz + (n.xz * uBedC.x - V.xz / max(V.y, 0.3) * 0.75) * bedD;
      vec3 bedCol = texture2D(tBed, (bedXZ + n.xz*.42) * uBedA.x).rgb * uBedTint + uBedAdd;
      float bedSun = max(L.y, 0.0) * sunVis;
      vec3 bedLit = bedCol * (uBodyLight * 0.9 + uSunColor * bedSun * 0.22) * uBedA.y;
#if defined(CW_TILE) || defined(CW_FOCUS)
      vec2 lightUV=receiver+L.xz*hit*.67;
      float gain=poolLight(lightUV,t,hit)*(1.-smoothstep(.65,1.85,hit))*bedSun*smoothstep(.02,.22,hit)*(1.-smoothstep(12.,40.,dist));
      vec3 caustic=1.+gain*uSunColor*1.18*float(CW_CAUSTIC_STRENGTH);
      bedLit*=caustic;
      sceneLit*=caustic;
#else
      if (uBedB.w > 0.001) {
        float bedFar = 1.0 - smoothstep(25.0, 60.0, dist);
        if (bedFar > 0.0) {
          float c1 = texture2D(tRipple, bedXZ / 4.1 + vec2(t * 0.021, t * 0.013)).b;
          float c2 = texture2D(tRipple, bedXZ / 2.9 - vec2(t * 0.017, -t * 0.011)).a;
          float ca = pow(1.0 - abs(c1 - c2), 14.0);
          bedLit += bedCol * uSunColor * (ca * uBedB.w * bedSun * bedFar * (1.0 - smoothstep(0.6, 3.0, depth) * 0.7));
        }
      }
#endif
#ifdef CW_SPECTRAL
      vec3 pass=exp(-vec3(1.48,.74,.62)*hit*uAbsorb*(1.+1./cosT))*(1.-smoothstep(.65,2.5,hit));
      vec3 scatter=mix(uShallow,uDeep,smoothstep(.25,2.45,hit))*uBodyLight;
      scatter=mix(scatter,body,smoothstep(1.6,2.5,hit));
      // A dark receiver returns little bounced light. Keep direct highlights
      // and the two-way colour loss while reducing the veil in those pockets.
      vec3 receiverLight=mix(bedLit,sceneLit,sceneWeight)*1.38;
      float bounce=smoothstep(.005,.23,dot(receiverLight,vec3(.21,.72,.07)));
      vec3 bedUnder=mix(scatter*mix(.48,1.,bounce),receiverLight,pass);
      // Respect the same artist reflection control as the open surface.
      float mirror=clamp(uReflection*(.038+.962*pow(1.-ndv,5.)),0.,1.);
      // Above unity, give dark objects extra contrast without increasing
      // sky glare across the transparent shallows.
      float shade=1.-smoothstep(.025,.25,dot(refl,vec3(.21,.72,.07)));
      mirror+=shade*(1.-mirror)*.76*smoothstep(1.,3.,uReflection)*uReflSource;
#else
      vec3 bedUnder = mix(body, mix(bedLit,sceneLit,sceneWeight), bedT);
      // Clear littoral water reveals cobbles, preserving the grazing horizon.
      float clear = (1.0-smoothstep(1.45,2.65,hit))*smoothstep(.045,.28,V.y)
                  * (1.0-smoothstep(.65,1.1,uBedA.z));
      float mirror = F * (1.0-.88*clear);
      bedUnder=mix(bedUnder,bedUnder*vec3(.57,1.18,1.07)+body*.22,clear);
#endif
      vec3 bedWater = mix(bedUnder,refl,mirror);
      water = mix(water, bedWater, bedK);
      a = mix(a, 1.0, bedK);
    }
  }
`;

export interface BedUniforms {
  tBed: { value: THREE.Texture | null };
  uBedOn: { value: number };
  uBedA: { value: THREE.Vector4 };
  uBedB: { value: THREE.Vector4 };
  uBedC: { value: THREE.Vector3 };
  uBedTint: { value: THREE.Color };
  uBedAdd: { value: THREE.Color };
}

export function makeBedUniforms(): BedUniforms {
  return {
    tBed: { value: null },
    uBedOn: { value: 0 },
    uBedA: { value: new THREE.Vector4(1 / 11, 1, 1, 0) },
    uBedB: { value: new THREE.Vector4(0, 0, 2, 0) },
    uBedC: { value: new THREE.Vector3(0.5, 0.05, 0.45) },
    uBedTint: { value: new THREE.Color(1, 1, 1) },
    uBedAdd: { value: new THREE.Color(0, 0, 0) },
  };
}

/** Write a (blended) bed into a material's uniforms. `caustics` false (the Low tier) forces them off. */
export function applyBed(
  uniforms: Record<string, THREE.IUniform>,
  bed: WaterBed,
  caustics: boolean,
): void {
  const u = uniforms as unknown as BedUniforms;
  if (!u.uBedOn) return;
  u.uBedOn.value = bed.on;
  if (bed.on <= 0) return;
  if (!u.tBed.value) u.tBed.value = bedTexture();
  u.uBedA.value.set(1 / Math.max(0.5, bed.tileM), bed.gain, bed.absorbMul, bed.gravel);
  u.uBedB.value.set(bed.floorMargin, bed.floorChannel, bed.channelM, caustics ? bed.caustics : 0);
  u.uBedC.value.set(bed.refract, bed.edgeLoM, Math.max(bed.edgeHiM, bed.edgeLoM + 0.01));
  u.uBedTint.value.set(bed.tint);
  u.uBedAdd.value.set(bed.add);
}
