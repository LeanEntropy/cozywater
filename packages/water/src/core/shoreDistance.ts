import { refineShore, shoreOffsets } from "./shoreOffsets.js";
import { boreEnergy, runUp, surfClock } from "./surf.js";
// Squared Euclidean distance by separable lower envelopes of parabolas.
// A finite sentinel handles scan lines containing no sites.
// With the signed depth (m) of every sample the waterline is placed between the samples.
export function shoreDistance(wet: Uint8Array, width: number, step = 1, depth?: Float32Array) {
  const height = wet.length / width;
  const n = Math.max(width, height);
  const sites = new Int32Array(n),
    starts = new Float64Array(n + 1),
    f = new Float64Array(n);
  const d = new Float32Array(wet.length),
    result = new Uint8Array(wet.length);
  // The nearest site of every sample, followed only to look up its offset.
  const offsets = depth && shoreOffsets(depth, wet, width);
  const nearest = new Int32Array(offsets ? wet.length : 0),
    owners = new Int32Array(offsets ? n : 0);
  function line(offset: number, stride: number, count: number) {
    let k = 0;
    sites[0] = 0;
    starts[0] = -Infinity;
    starts[1] = Infinity;
    f[0] = d[offset] ?? 0;
    for (let q = 1; q < count; q++) {
      f[q] = d[offset + q * stride] ?? 0;
      let cross: number;
      for (;;) {
        const i = sites[k] ?? 0;
        cross = ((f[q] ?? 0) - (f[i] ?? 0)) / (2 * (q - i)) + (q + i) / 2;
        if (cross > (starts[k] ?? 0)) break;
        k--;
      }
      sites[++k] = q;
      starts[k] = cross;
      starts[k + 1] = Infinity;
    }
    if (offsets) for (let q = 0; q < count; q++) owners[q] = nearest[offset + q * stride] ?? 0;
    k = 0;
    for (let q = 0; q < count; q++) {
      while ((starts[k + 1] ?? 0) < q) k++;
      const i = sites[k] ?? 0;
      d[offset + q * stride] = (f[i] ?? 0) + (q - i) ** 2;
      if (offsets) nearest[offset + q * stride] = owners[i] ?? 0;
    }
  }
  for (const target of [0, 1]) {
    for (let i = 0; i < wet.length; i++) d[i] = wet[i] === target ? 0 : 1e9;
    for (let i = 0; i < nearest.length; i++) nearest[i] = i;
    for (let j = 0; j < height; j++) line(j * width, 1, width);
    for (let i = 0; i < width; i++) line(i, width, height);
    for (let i = 0; i < wet.length; i++)
      if (wet[i] !== target) {
        const gap = Math.sqrt(d[i] ?? 0);
        const placed = offsets
          ? refineShore(gap, offsets[nearest[i] ?? 0] ?? NaN, offsets[i] ?? NaN)
          : gap - 0.5;
        const distance = placed * step * (target ? -1 : 1);
        result[i] = Math.round(Math.max(0, Math.min(1, (distance + 4) / 32)) * 255);
      }
  }
  return result;
}

export function shoreAt(
  data: Uint8Array,
  width: number,
  x: number,
  z: number,
  step = 1,
  stride = 1,
  channel = 0,
) {
  const height = data.length / (width * stride);
  if (x < 0 || z < 0 || x > width * step || z > height * step) return 28;
  const u = x / step - 0.5,
    v = z / step - 0.5,
    i = Math.floor(u),
    j = Math.floor(v);
  const read = (a: number, b: number) =>
    data[
      stride *
        (Math.max(0, Math.min(height - 1, b)) * width + Math.max(0, Math.min(width - 1, a))) +
        channel
    ] ?? 0;
  const row = (b: number) => read(i, b) * (1 - u + i) + read(i + 1, b) * (u - i);
  return ((row(j) * (1 - v + j) + row(j + 1) * (v - j)) * 32) / 255 - 4;
}

// Store the seaward gradient and the 5 m neighbourhood's curvature beside
// distance. Positive curvature exposes a headland, negative shelters a bay.
export function shoreField(d: Uint8Array, w: number, res: number) {
  const out = new Uint8Array(d.length * 4),
    h = d.length / w,
    k = 5 * res;
  for (let i = 0; i < d.length; i++) {
    const v = d[i] ?? 0;
    out[4 * i] = v;
    if (v > 120) continue;
    const x = i % w,
      z = Math.floor(i / w);
    const dx = (d[i + res] ?? v) - (d[i - res] ?? v),
      dz = (d[i + w * res] ?? v) - (d[i - w * res] ?? v);
    const scale = 127 / Math.max(1, Math.hypot(dx, dz));
    out[4 * i + 1] = Math.round(128 + dx * scale);
    out[4 * i + 2] = Math.round(128 + dz * scale);
    const curve =
      x >= k && x < w - k && z >= k && z < h - k
        ? (d[i + k] ?? v) + (d[i - k] ?? v) + (d[i + w * k] ?? v) + (d[i - w * k] ?? v) - 4 * v
        : 0;
    out[4 * i + 3] = Math.min(255, Math.max(0, 128 + curve * 5));
  }
  return out;
}

// CPU twin of the shaders' arrival(): the surf clock at the waterline with the constants of
// a bare createShore() material, the newest bore's energy and the furthest run-up front of
// the last three bores for a run of 1 m (core/surf.ts).
export function shoreWave(x: number, z: number, cycles: number, exposure = 0) {
  const shape = { cycles, rate: 0.74, incidence: 1, variation: 1, crowding: 0.625 };
  const { clock, set, patch } = surfClock(x, z, shape);
  const fronts = runUp(x, z, 1, exposure, shape);
  return {
    phase: clock - Math.floor(clock),
    energy: boreEnergy(Math.floor(clock), set, patch, exposure, shape),
    run: Math.max(...fronts.map((f) => f.front)),
  };
}
