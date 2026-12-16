// The water map: one small top-down RGBA8 texture per water body, baked once on the CPU from
// the same functions the game queries (so the shader and waterAt() agree).
//   R = depth below the surface / MAP_DEPTH_RANGE (the shallows ramp and the swell fade)
//   G, B = flow direction * flow magnitude (0..1), encoded byte 128 = still
//   A = sun visibility (1 = open sky, 0 = under the canopy: the tunnel kills the glitter)
// At 1.5-2 m per texel the shallows ramp is smooth (linear filtering); a 512x512 map is 1 MB.

import * as THREE from "three";
import type { Wave } from "./params.js";
import { resolveBody, type WaterBody } from "./waterAt.js";
export const MAP_DEPTH_RANGE = 8;

export interface WaterMapSample {
  /** metres below the water level (<= 0: dry land) */
  depth: number;
  /** flow, unit-scaled 0..1 per axis (multiplied by look.flowSpeed in the shader) */
  flowX: number;
  flowZ: number;
  /** 0..1 */
  sun: number;
}

export interface MapRect {
  x0: number;
  z0: number;
  sizeX: number;
  sizeZ: number;
}

export function bakeWaterMap(
  rect: MapRect,
  res: number,
  sample: (x: number, z: number) => WaterMapSample,
  rows = res,
): THREE.DataTexture {
  const data = new Uint8Array(res * rows * 4);
  const enc = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
  for (let j = 0; j < rows; j++) {
    const z = rect.z0 + ((j + 0.5) / rows) * rect.sizeZ;
    for (let i = 0; i < res; i++) {
      const x = rect.x0 + ((i + 0.5) / res) * rect.sizeX;
      const s = sample(x, z);
      const o = (j * res + i) * 4;
      data[o] = enc(s.depth / MAP_DEPTH_RANGE);
      data[o + 1] = 128 + Math.round(127 * Math.max(-1, Math.min(1, s.flowX)));
      data[o + 2] = 128 + Math.round(127 * Math.max(-1, Math.min(1, s.flowZ)));
      data[o + 3] = enc(s.sun);
    }
  }
  const tex = new THREE.DataTexture(data, res, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------------------
// W-01a: ownership-aware bakes and the CPU twin of the shader's map fetch.

const DRY: WaterMapSample = { depth: 0, flowX: 0, flowZ: 0, sun: 1 };

/** Bake the map of one MATERIAL GROUP (the bodies drawn by one WaterMaterial; a group never
 * spans two levels): every point gets the values of the body that owns it (resolveBody, by
 * priority) if that body is in the group, else it bakes dry. So two materials never both
 * draw where the CPU says one body is, at the same level or across levels. Swell, colours and
 * flow speed are per material, so the sea and the lake are two groups even at one level. */
export function bakeGroupMap(
  bodies: readonly WaterBody[],
  inGroup: (body: WaterBody) => boolean,
  rect: MapRect,
  res: number,
  sampleOf: (body: WaterBody, x: number, z: number) => WaterMapSample,
): THREE.DataTexture {
  return bakeWaterMap(rect, res, (x, z) => {
    const o = resolveBody(bodies, x, z);
    return o && inGroup(o) ? sampleOf(o, x, z) : DRY;
  });
}

/** The shader's mapSample() on the CPU: the same RGBA8 bytes, the same bilinear filter with
 * clamp-to-edge and texel centres, the same out-of-rect default (uDefaultDepth, still, sun 1). */
export class WaterMapCPU {
  readonly data: Uint8Array;
  readonly res: number;
  readonly rect: MapRect;
  readonly defaultDepth: number;
  readonly rows: number;
  constructor(data: Uint8Array, res: number, rect: MapRect, defaultDepth: number, rows = res) {
    this.data = data;
    this.res = res;
    this.rect = rect;
    this.defaultDepth = defaultDepth;
    this.rows = rows;
  }
  static fromTexture(tex: THREE.DataTexture, rect: MapRect, defaultDepth: number): WaterMapCPU {
    return new WaterMapCPU(
      tex.image.data as Uint8Array,
      tex.image.width,
      rect,
      defaultDepth,
      tex.image.height,
    );
  }

  /** raw channel values 0..1 (R depth / range, GB flow * 0.5 + 0.5, A sun) */
  raw(x: number, z: number, out: [number, number, number, number]): typeof out {
    const u = (x - this.rect.x0) / this.rect.sizeX;
    const v = (z - this.rect.z0) / this.rect.sizeZ;
    if (u < 0 || v < 0 || u > 1 || v > 1) {
      out[0] = this.defaultDepth / MAP_DEPTH_RANGE;
      out[1] = 128 / 255;
      out[2] = 128 / 255;
      out[3] = 1;
      return out;
    }
    const n = this.res;
    const tx = u * n - 0.5;
    const ty = v * this.rows - 0.5;
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    const fx = tx - ix;
    const fy = ty - iy;
    const cx0 = Math.min(n - 1, Math.max(0, ix));
    const cx1 = Math.min(n - 1, Math.max(0, ix + 1));
    const cy0 = Math.min(this.rows - 1, Math.max(0, iy));
    const cy1 = Math.min(this.rows - 1, Math.max(0, iy + 1));
    const d = this.data;
    for (let c = 0; c < 4; c++) {
      const a = d[(cy0 * n + cx0) * 4 + c] ?? 0;
      const b = d[(cy0 * n + cx1) * 4 + c] ?? 0;
      const e = d[(cy1 * n + cx0) * 4 + c] ?? 0;
      const f = d[(cy1 * n + cx1) * 4 + c] ?? 0;
      const top = a + (b - a) * fx;
      const bot = e + (f - e) * fx;
      out[c] = (top + (bot - top) * fy) / 255;
    }
    return out;
  }

  private readonly tmp: [number, number, number, number] = [0, 0, 0, 0];
  sample(x: number, z: number): WaterMapSample {
    const r = this.raw(x, z, this.tmp);
    return {
      depth: r[0] * MAP_DEPTH_RANGE,
      flowX: (r[1] * 255 - 128) / 127,
      flowZ: (r[2] * 255 - 128) / 127,
      sun: r[3],
    };
  }
}

/** Production bodies: identity (who owns a point) from the authored bodies by priority, depth
 * and flow from the baked map of the body's level, read through the CPU twin. waterAt() on
 * these returns what the shader draws. */
export function mapBackedBodies(
  authored: readonly WaterBody[],
  mapOf: (body: WaterBody) => WaterMapCPU | undefined,
): WaterBody[] {
  return authored.map((b) => {
    const map = mapOf(b);
    if (!map) throw new Error(`mapBackedBodies: no map for body "${b.id}"`);
    const owns = (x: number, z: number): boolean => resolveBody(authored, x, z) === b;
    return {
      id: b.id,
      level: b.level,
      priority: b.priority,
      depthAt: (x: number, z: number) => (owns(x, z) ? map.sample(x, z).depth : 0),
      flowAt: (x: number, z: number): [number, number] => {
        if (!owns(x, z)) return [0, 0];
        const s = map.sample(x, z);
        return [s.flowX, s.flowZ];
      },
      flowSpeed: () => b.flowSpeed(),
      swellAmp: () => b.swellAmp(),
      ...(b.swellWaves ? { swellWaves: () => (b.swellWaves as () => readonly Wave[])() } : {}),
      ...(b.swellFade
        ? { swellFade: () => (b.swellFade as () => readonly [number, number])() }
        : {}),
    };
  });
}
