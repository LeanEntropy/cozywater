import * as T from "three";
import { shoreAt } from "../core/shoreDistance.js";
import type { MapRect } from "../core/waterMap.js";

type Stamp = (x: number, z: number, radius: number) => void;
export function createContacts(
  rect: MapRect,
  shoreUniforms: { tShore: T.IUniform<T.DataTexture | null> },
) {
  // Separate sub-texel contact field keeps the bank phase continuous behind small posts.
  // Snap to whole metres so resampling a moving window doesn't shimmer.
  const span = 64,
    size = 512,
    scale = size / span;
  const data = new Uint8Array(size * size);
  const texture = new T.DataTexture(data, size, size, T.RedFormat);
  texture.minFilter = texture.magFilter = T.LinearFilter;
  const origin = new T.Vector2(Infinity, Infinity);
  const contactUniforms = { tContact: { value: texture }, contactOrigin: { value: origin } };
  const stamps: [number, number, number][] = [];
  // Static contacts are rasterized once at load in sparse 8 m tiles. Translating
  // the window by whole metres preserves the texel centres and every arc.
  const tile = 64;
  // Origins are multiples of eight samples. Copy four bytes at a time without
  // allocating subarray views for each row in the streaming path.
  const words = new Uint32Array(data.buffer);
  const tiles = new Map<number, { bytes: Uint8Array; words: Uint32Array }>();
  const key = (x: number, z: number) => z * 65536 + x;
  function copyTiles() {
    const ox = origin.x * scale,
      oz = origin.y * scale;
    data.fill(0);
    for (let tz = Math.floor(oz / tile); tz * tile < oz + size; tz++) {
      const dz = tz * tile - oz;
      for (let tx = Math.floor(ox / tile); tx * tile < ox + size; tx++) {
        const src = tiles.get(key(tx, tz));
        if (!src) continue;
        const dx = tx * tile - ox;
        const start = Math.max(0, -dx),
          end = Math.min(tile, size - dx);
        for (let j = Math.max(0, -dz); j < Math.min(tile, size - dz); j++) {
          let dst = ((j + dz) * size + dx + start) >>> 2;
          for (let i = (j * tile + start) >>> 2; i < (j * tile + end) >>> 2; i++)
            words[dst++] = src.words[i] ?? 0;
        }
      }
    }
  }
  function stamp(x: number, z: number, r: number, bake = false, foam = 1) {
    const cx = (x - (bake ? 0 : origin.x)) * scale,
      cz = (z - (bake ? 0 : origin.y)) * scale;
    // Above unit strength, breaking surf wraps onto the sheltered side.
    const wrap = bake ? 0 : T.MathUtils.smoothstep(rings, 1, 2);
    const length = bake ? 1.55 : 1.55 * streaks;
    const reach = (r + Math.max(2, length)) * scale;
    if (!bake && (cx < -reach || cz < -reach || cx > size + reach || cz > size + reach)) return;
    const shore = shoreUniforms.tShore.value;
    if (!shore) return;
    // The live map of a moving level names the baked one it was made from.
    const { image } = (shore.userData?.shore as T.DataTexture | undefined) ?? shore;
    const depth = (dx: number, dz: number) =>
      shoreAt(
        image.data as Uint8Array,
        image.width,
        x + dx - rect.x0,
        z + dz - rect.z0,
        rect.sizeX / image.width,
        4,
      );
    const dx = depth(1, 0) - depth(-1, 0),
      dz = depth(0, 1) - depth(0, -1);
    const len = Math.hypot(dx, dz);
    const nx = len > 0.1 ? dx / len : 0.6,
      nz = len > 0.1 ? dz / len : 0.8;
    const lo = bake ? -Infinity : 0,
      hi = bake ? Infinity : size;
    for (let j = Math.max(lo, Math.floor(cz - reach)); j < Math.min(hi, cz + reach); j++)
      for (let i = Math.max(lo, Math.floor(cx - reach)); i < Math.min(hi, cx + reach); i++) {
        const a = (i + 0.5 - cx) / scale,
          b = (j + 0.5 - cz) / scale;
        const distance = Math.sqrt(a * a + b * b),
          face = a * nx + b * nz;
        const arc =
          (1 - T.MathUtils.smoothstep(distance - r, 0.045 + wrap * 0.21, 0.26 + wrap * 0.38)) *
          T.MathUtils.lerp(T.MathUtils.smoothstep(face, -0.04, r * 0.6), 0.72, wrap);
        const trail = Math.abs(a * nz - b * nx) - r;
        const streak =
          (1 - T.MathUtils.smoothstep(Math.abs(trail), 0.02, 0.16)) *
          (1 - T.MathUtils.smoothstep(-face, 0, Math.max(0.001, length))) *
          Number(face < 0);
        const value = Math.round(
          255 *
            foam *
            Math.min(1, Math.max(arc * (bake ? 1 : rings), (length > 0 ? 0.66 : 0) * streak)),
        );
        if (!value) continue;
        if (bake) {
          const tx = Math.floor(i / tile),
            tz = Math.floor(j / tile),
            id = key(tx, tz);
          let cell = tiles.get(id);
          if (!cell) {
            const bytes = new Uint8Array(tile * tile);
            cell = { bytes, words: new Uint32Array(bytes.buffer) };
            tiles.set(id, cell);
          }
          const index = (j - tz * tile) * tile + i - tx * tile;
          cell.bytes[index] = Math.max(cell.bytes[index] ?? 0, value);
        } else {
          const k = i + j * size;
          data[k] = Math.max(data[k] ?? 0, value);
        }
      }
  }
  let rings = 1,
    streaks = 1;
  const objects = new Set<{ x: number; z: number; radius: number; foam: number }>();
  let dirty = false;
  function addObstacle(
    input: T.Mesh | { x: number; z: number; radius: number },
    opts?: { foam?: number },
  ) {
    const sphere =
      input instanceof T.Mesh
        ? new T.Box3().setFromObject(input).getBoundingSphere(new T.Sphere())
        : null;
    const { x, z, radius } = sphere
      ? { ...sphere.center, radius: sphere.radius }
      : (input as { x: number; z: number; radius: number });
    const foam = opts?.foam ?? 1;
    if (![x, z, radius, foam].every(Number.isFinite) || radius <= 0 || foam < 0 || foam > 1)
      throw Error("Invalid obstacle");
    const item = { x, z, radius, foam };
    objects.add(item);
    dirty = true;
    return {
      remove() {
        if (objects.delete(item)) dirty = true;
      },
    };
  }
  let spans = -1,
    count = 0;
  function setFoam(r: number, s: number, surf: number) {
    // Quantize the extra wrap to avoid restamping on every calm-cycle tick.
    if (r > 1) r = 1 + ((r - 1) * Math.round(surf * 32)) / 32;
    if (r === rings && s === streaks) return;
    rings = r;
    streaks = s;
    dirty = true;
  }
  function updateContacts(x: number, z: number, built: number, dynamic: (stamp: Stamp) => void) {
    if (
      Math.abs(origin.x + span / 2 - x) < 6 &&
      Math.abs(origin.y + span / 2 - z) < 6 &&
      !dirty &&
      spans === built &&
      count === stamps.length
    )
      return;
    spans = built;
    if (!shoreUniforms.tShore.value) return;
    while (count < stamps.length) {
      const item = stamps[count++];
      if (item) stamp(...item, true);
    }
    origin.set(Math.round(x) - span / 2, Math.round(z) - span / 2);
    copyTiles();
    dynamic(stamp);
    for (const o of objects) stamp(o.x, o.z, o.radius, false, o.foam);
    dirty = false;
    texture.needsUpdate = true;
  }
  return {
    setFoam,
    addObstacle,
    obstacles: objects as ReadonlySet<{ x: number; z: number; radius: number }>,
    contactUniforms,
    updateContacts,
    stamps,
    dispose: () => texture.dispose(),
  };
}
