// Procedural textures for the water kit (no art files, generated once at start-up).
//
// tRipple (RGBA8, 256 px, tileable, mipmapped):
//   RG = slope (d/dx, d/dz) of a small crested wind-sea height field, 0.5 = flat,
//        RMS 1/3 of the range. Sampled at two scales it gives wavelets with crests.
//   B  = smooth low-frequency value noise (cat's-paw gate, cloud breakup, glass breathing).
//   A  = a second, independent value noise (rain-ring cell jitter, sparkle gate).

import * as THREE from "three";

function hash2(ix: number, iy: number, p: number, salt: number): [number, number] {
  const x = ((ix % p) + p) % p;
  const y = ((iy % p) + p) % p;
  const a = x * 127.1 + y * 311.7 + salt * 17.3;
  const b = x * 269.5 + y * 183.3 + salt * 91.7;
  const f = (v: number): number => v - Math.floor(v);
  return [f(Math.sin(a) * 43758.5453) * 2 - 1, f(Math.sin(b) * 43758.5453) * 2 - 1];
}

/** periodic gradient noise with different cell counts per axis (px across u, py across v) */
function noiseField(px: number, py: number, salt: number) {
  // The lattice repeats for every texel in a cell. Hash each corner once.
  const gradients = Array.from({ length: px * py }, (_, i) =>
    hash2((i % px) + Math.floor(i / px) * 57, salt * 131 + 7, 1 << 20, salt),
  );
  const g = (x: number, y: number) =>
    gradients[(y % py) * px + (x % px)] ?? (gradients[0] as [number, number]);
  return (u: number, v: number) => {
    const qx = u * px;
    const qy = v * py;
    const ix = Math.floor(qx);
    const iy = Math.floor(qy);
    const fx = qx - ix;
    const fy = qy - iy;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const ga = g(ix, iy);
    const gb = g(ix + 1, iy);
    const gc = g(ix, iy + 1);
    const gd = g(ix + 1, iy + 1);
    const va = ga[0] * fx + ga[1] * fy;
    const vb = gb[0] * (fx - 1) + gb[1] * fy;
    const vc = gc[0] * fx + gc[1] * (fy - 1);
    const vd = gd[0] * (fx - 1) + gd[1] * (fy - 1);
    return va + ux * (vb - va) + uy * (vc - va) + ux * uy * (va - vb - vc + vd);
  };
}

function valueNoise(qx: number, qy: number, p: number, lat: Float32Array): number {
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const fx = qx - ix;
  const fy = qy - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const at = (x: number, y: number): number =>
    lat[(((y % p) + p) % p) * p + (((x % p) + p) % p)] ?? 0;
  const a = at(ix, iy);
  const b = at(ix + 1, iy);
  const c = at(ix, iy + 1);
  const d = at(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * tFoam (RGBA8, 256 px, tileable, mipmapped), cellular foam.
 *   R = lace: the walls between Worley cells (10 across the tile) with a finer octave (23 across):
 *       what is left of foam as it thins.
 *   G = body: soft blobs (7 across) with small bubbles (31 across): where foam is still thick.
 *   B = rounded contact bubbles from distances to centres, independent of cell edges.
 * The water erodes R/G against the foam amount, so foam dissolves into lace instead of fading as a
 * flat white.
 */
export function makeFoamTexture(): THREE.DataTexture {
  const N = 256;
  let seed = 4127;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const cells = (p: number): Float32Array => {
    const pts = new Float32Array(p * p * 2);
    for (let i = 0; i < pts.length; i++) pts[i] = rnd();
    return pts;
  };
  /** [F1, F2] in cell units for a periodic jittered grid of p cells */
  const worley = (u: number, v: number, p: number, pts: Float32Array): [number, number] => {
    const qx = u * p;
    const qy = v * p;
    const ix = Math.floor(qx);
    const iy = Math.floor(qy);
    let f1 = 9;
    let f2 = 9;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const cx = (((ix + dx) % p) + p) % p;
        const cy = (((iy + dy) % p) + p) % p;
        const o = (cy * p + cx) * 2;
        const px = ix + dx + (pts[o] ?? 0.5);
        const py = iy + dy + (pts[o + 1] ?? 0.5);
        const d = (qx - px) ** 2 + (qy - py) ** 2;
        if (d < f1) {
          f2 = f1;
          f1 = d;
        } else if (d < f2) f2 = d;
      }
    return [Math.sqrt(f1), Math.sqrt(f2)];
  };
  const sst = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const A = cells(10);
  const B = cells(23);
  const C = cells(7);
  const D = cells(31);
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N;
      const v = (y + 0.5) / N;
      const a = worley(u, v, 10, A);
      const b = worley(u, v, 23, B);
      const c = worley(u, v, 7, C);
      const d = worley(u, v, 31, D);
      const lace =
        0.65 * (1 - sst(0.02, 0.22, a[1] - a[0])) + 0.35 * (1 - sst(0.03, 0.3, b[1] - b[0]));
      const body = 0.7 * (1 - sst(0.15, 0.75, c[0])) + 0.3 * (1 - sst(0.1, 0.6, d[0]));
      const o = (y * N + x) * 4;
      data[o] = Math.round(Math.min(1, lace) * 255);
      data[o + 1] = Math.round(Math.min(1, body) * 255);
      data[o + 2] = Math.round(255 * (1 - sst(0.09, 0.49, d[0])));
      data[o + 3] = 255;
    }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function makeRippleTexture(anisotropy = 1): THREE.DataTexture {
  const N = 256;
  let seed = 9871;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const PB = 4;
  const latB = new Float32Array(PB * PB).map(() => rnd());
  const PA = 6;
  const latA = new Float32Array(PA * PA).map(() => rnd());
  const data = new Uint8Array(N * N * 4);
  // RG = the slope of a small wind-sea height field: three octaves of periodic gradient
  // noise, longer across the wind than along it (crests, not blobs), the middle octave folded into
  // ridges (pointed crests catch the sun). Slopes by central differences, normalised so the
  // decoded value has an RMS of 1/3 (the shader's RIPPLE_GAIN is per that unit).
  const H = new Float32Array(N * N);
  const low = noiseField(5, 8, 1),
    mid = noiseField(9, 15, 2),
    high = noiseField(19, 28, 3);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N;
      const v = (y + 0.5) / N;
      const n1 = low(u, v);
      const n2 = mid(u, v);
      const n3 = high(u, v);
      H[y * N + x] = n1 + 0.55 * (0.5 - Math.abs(n2) * 1.6) + 0.3 * n3;
    }
  }
  const at = (x: number, y: number): number => H[((y + N) % N) * N + ((x + N) % N)] ?? 0;
  const SX = new Float32Array(N * N);
  const SY = new Float32Array(N * N);
  let sum = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const sx = at(x + 1, y) - at(x - 1, y);
      const sy = at(x, y + 1) - at(x, y - 1);
      SX[y * N + x] = sx;
      SY[y * N + x] = sy;
      sum += sx * sx + sy * sy;
    }
  }
  const rms = Math.sqrt(sum / (2 * N * N)) || 1;
  const enc = (v: number): number => Math.round(Math.min(1, Math.max(0, v * 0.5 + 0.5)) * 255);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N;
      const v = (y + 0.5) / N;
      const o = (y * N + x) * 4;
      data[o] = enc((SX[y * N + x] ?? 0) / (3 * rms));
      data[o + 1] = enc((SY[y * N + x] ?? 0) / (3 * rms));
      data[o + 2] = Math.round(valueNoise(u * PB, v * PB, PB, latB) * 255);
      data[o + 3] = Math.round(valueNoise(u * PA, v * PA, PA, latA) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
