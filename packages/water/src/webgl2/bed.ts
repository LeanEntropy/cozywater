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
  const ctx = canvas.getContext("2d");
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
uniform vec3 uBedC;      // refract, edgeLo, edgeHi
uniform vec3 uBedTint;
uniform vec3 uBedAdd;
`;

/** Injected right after the kit's alpha line: `water` is premultiplied by `a`. Needs depth, T, F,
 *  body, refl, n, V, L, sunVis, dist, t (all kit locals). */
export const BED_GLSL = /* glsl */ `
  if (uBedOn > 0.001) {
    float bedK = uBedOn * smoothstep(uBedC.y, uBedC.z, depth);
    if (bedK > 0.001) {
      float bedCh = smoothstep(uBedB.z * 0.45, uBedB.z, depth);
      // gravel bars: patches at the margins read shallower (the channel absorbs)
      float bedBar = texture2D(tRipple, vWorld.xz / 57.0 + 0.31).b;
      float bedDepth = depth * mix(1.0 - uBedA.w * (1.0 - smoothstep(0.38, 0.62, bedBar)), 1.0, bedCh);
      float bedPath = bedDepth / max(cosT, 0.05) + bedDepth;
      float bedT = exp(-uAbsorb * uBedA.z * bedPath);
      // looking steeply down the bed shows through whatever the depth (round the raft)
      float bedFloor = mix(uBedB.x, uBedB.y, bedCh) * smoothstep(0.30, 0.53, V.y)
        * (1.0 - smoothstep(uBedB.z * 1.5, uBedB.z * 3.0, depth));
      bedT = max(bedT, bedFloor);
      float bedD = min(depth, 2.5);
      vec2 bedXZ = vWorld.xz + (n.xz * uBedC.x - V.xz / max(V.y, 0.3) * 0.75) * bedD;
      vec3 bedCol = texture2D(tBed, (bedXZ + n.xz*.42) * uBedA.x).rgb * uBedTint + uBedAdd;
      float bedSun = max(L.y, 0.0) * sunVis;
      vec3 bedLit = bedCol * (uBodyLight * 0.9 + uSunColor * bedSun * 0.22) * uBedA.y;
      if (uBedB.w > 0.001) {
        float bedFar = 1.0 - smoothstep(25.0, 60.0, dist);
        if (bedFar > 0.0) {
          float c1 = texture2D(tRipple, bedXZ / 4.1 + vec2(t * 0.021, t * 0.013)).b;
          float c2 = texture2D(tRipple, bedXZ / 2.9 - vec2(t * 0.017, -t * 0.011)).a;
          float ca = pow(1.0 - abs(c1 - c2), 14.0);
          bedLit += bedCol * uSunColor * (ca * uBedB.w * bedSun * bedFar * (1.0 - smoothstep(0.6, 3.0, depth) * 0.7));
        }
      }
      vec3 bedUnder = mix(body, bedLit, bedT);
      // Clear littoral water reveals cobbles, preserving the grazing horizon.
      float clear = (1.0-smoothstep(1.45,2.65,depth))*smoothstep(.045,.28,V.y)
                  * (1.0-smoothstep(.65,1.1,uBedA.z));
      float mirror = F * (1.0-.88*clear);
      bedUnder=mix(bedUnder,bedUnder*vec3(.57,1.18,1.07)+body*.22,clear);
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
