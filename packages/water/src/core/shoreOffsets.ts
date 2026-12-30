// Where the waterline lies between two samples: depth divided by the slope of the bed.

/** A bed counts as even while its slope changes by less than this share over one sample. */
const EVEN = 0.4;

/** Signed distance to the waterline in samples, wet positive, for samples on an even bed. NaN at
 * walls and steps, on flat ground, at the edge of the map and where `depth` and `wet` disagree.
 * Depth has to be signed: with dry land clamped to 0 the samples beside it stay out. */
export function shoreOffsets(depth: Float32Array, wet: Uint8Array, width: number) {
  const out = new Float32Array(depth.length).fill(NaN);
  const at = (i: number) => depth[i] ?? 0;
  for (let i = width + 1; i < depth.length - width - 1; i++) {
    const x = i % width;
    if (x === 0 || x === width - 1) continue;
    const d = at(i),
      l = at(i - 1),
      r = at(i + 1),
      b = at(i - width),
      t = at(i + width);
    if (d > 0 !== (wet[i] ?? 0) > 0 || !d || !l || !r || !b || !t) continue;
    const slope = Math.hypot(r - l, t - b) / 2;
    const bend = Math.max(Math.abs(l + r - 2 * d), Math.abs(b + t - 2 * d));
    if (bend < EVEN * slope) out[i] = d / slope;
  }
  return out;
}

/** Moves a distance from the sample grid to the waterline. `gap` is the distance in samples to
 * the nearest sample across the waterline, `site` the offset of that sample and `own` the offset
 * of the sample itself. The result is that of the plain grid, `gap - 0.5`, unless both samples
 * lie on an even bed and agree with it to about one sample. */
export function refineShore(gap: number, site: number, own: number) {
  const grid = gap - 0.5;
  if (Number.isNaN(site)) return grid;
  const past = Math.abs(site);
  const far = past <= 1.2 ? gap - Math.min(1, past) : grid;
  if (Number.isNaN(own)) return far;
  const near = Math.abs(own);
  const agree = 1 - Math.min(1, Math.max(0, (Math.abs(near - far) - 0.75) * 2));
  const t = Math.min(1, Math.max(0, (far - 1.5) / 2));
  return far + (near - far) * agree * (1 - t * t * (3 - 2 * t));
}
