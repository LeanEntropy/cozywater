import * as T from "three";
import { shoreDistance, shoreField } from "../core/shoreDistance.js";
import { bakeWaterMap, MAP_DEPTH_RANGE, type MapRect, WaterMapCPU } from "../core/waterMap.js";
import { decodeBake, fetchBake } from "./maps.js";

type Surface = (x: number, z: number) => number;
export type ShoreSource =
  | { heightmap: Surface; resolution?: number }
  | { mesh: T.Mesh | T.Mesh[]; resolution?: number }
  | { sdf: Float32Array | Uint8Array; width: number; height: number; range: [number, number] }
  | { baked: string };

export interface BakeOptions {
  source?: ShoreSource;
  level?: number;
  /** Samples per metre. Explicit resolution on terrain sources uses metres per sample. */
  density?: 1 | 2;
  flow?: (x: number, z: number) => [number, number];
  /** Max absolute velocity of one component, in m/s. Also set look.flowSpeed to this value. */
  flowScale?: number;
  shade?: Surface;
  /** Optional worker entry for the distance transform. The mask and the signed depth cross the boundary. */
  worker?: () => Worker;
}

// Rasterise the highest triangle at each texel centre. A vertical wall has no
// projected area. Missing terrain leaves the default open-water depth.
function raster(rect: MapRect, meshes: T.Mesh[], density: number): Surface {
  const w = rect.sizeX * density,
    h = rect.sizeZ * density;
  const heights = new Float32Array(w * h).fill(-Infinity);
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const { index, attributes } = mesh.geometry;
    const position = attributes.position;
    if (!position) throw Error("Shore mesh has no positions");
    const vertex = (i: number, v: T.Vector3) => {
      v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      v.x = (v.x - rect.x0) * density - 0.5;
      v.z = (v.z - rect.z0) * density - 0.5;
    };
    const count = index?.count ?? position.count;
    for (let i = 0; i + 2 < count; i += 3) {
      vertex(i, a);
      vertex(i + 1, b);
      vertex(i + 2, c);
      const ux = b.x - a.x,
        uz = b.z - a.z,
        vx = c.x - a.x,
        vz = c.z - a.z;
      const det = ux * vz - uz * vx;
      if (Math.abs(det) < 1e-10) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))),
        x1 = Math.min(w - 1, Math.floor(Math.max(a.x, b.x, c.x)));
      const z0 = Math.max(0, Math.ceil(Math.min(a.z, b.z, c.z))),
        z1 = Math.min(h - 1, Math.floor(Math.max(a.z, b.z, c.z)));
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) {
          const u = ((x - a.x) * vz - (z - a.z) * vx) / det,
            v = ((z - a.z) * ux - (x - a.x) * uz) / det;
          if (u < -1e-7 || v < -1e-7 || u + v > 1 + 1e-7) continue;
          const y = a.y + u * (b.y - a.y) + v * (c.y - a.y);
          heights[z * w + x] = Math.max(heights[z * w + x] ?? -Infinity, y);
        }
    }
  }
  return (x, z) =>
    heights[Math.floor((z - rect.z0) * density) * w + Math.floor((x - rect.x0) * density)] ??
    -Infinity;
}

export interface DistanceJob {
  mask: Uint8Array<ArrayBuffer>;
  width: number;
  density: number;
  /** Signed depth (m) of every sample. Places the waterline between the samples. */
  depth?: Float32Array<ArrayBuffer>;
  /** Return the finished field (shoreField, 4 bytes a sample) instead of the distance alone. */
  field?: boolean;
}
export function distanceJob({ mask, width, density, depth, field }: DistanceJob) {
  const distance = shoreDistance(mask, width, 1 / density, depth);
  return field ? shoreField(distance, width, density) : distance;
}
/** Runs one job at a time in a worker that stays alive. */
export async function runJob(job: DistanceJob, worker: Worker) {
  const count = job.mask.length;
  const result = await new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = (event) => resolve(event.data);
    worker.onerror = (event) => reject(Error(event.message));
    worker.onmessageerror = () => reject(Error("Unreadable distance field"));
    worker.postMessage(job, [job.mask.buffer, ...(job.depth ? [job.depth.buffer] : [])]);
  });
  if (!(result instanceof Uint8Array) || ![count, job.field && 4 * count].includes(result.length))
    throw Error("Invalid distance field");
  return result;
}
async function transform(job: DistanceJob, worker?: Worker) {
  if (!worker) return distanceJob(job);
  try {
    return await runJob(job, worker);
  } finally {
    worker.terminate();
  }
}

/** Samples per metre that a source is baked at when the quality asks for `density`. */
export function densityOf(source: ShoreSource | undefined, rect: MapRect, density: number) {
  if (source && "sdf" in source) return source.width / rect.sizeX;
  return source && "resolution" in source && source.resolution !== undefined
    ? 1 / source.resolution
    : density;
}
/** The height of the ground, for sources that know it. */
export function groundOf(source: ShoreSource, rect: MapRect, density: number) {
  if ("heightmap" in source) return source.heightmap;
  if ("mesh" in source)
    return raster(rect, Array.isArray(source.mesh) ? source.mesh : [source.mesh], density);
  return undefined;
}

/** Float SDF values are metres, bytes span range. Positive values are wet.
 * Without a separate bottom, use signed distance as a 1:1 shelf depth. */
export async function loadWaterMaps(rect: MapRect, options: BakeOptions = {}) {
  const { source, level = 0, flowScale = 1 } = options;
  if (source && "baked" in source)
    return decodeBake(await fetchBake(source.baked), rect, options.density ?? 1);
  const sdf = source && "sdf" in source ? source : undefined;
  const density = densityOf(source, rect, options.density ?? 1);
  const w = rect.sizeX * density,
    h = rect.sizeZ * density;
  if (
    !Number.isSafeInteger(density) ||
    density < 1 ||
    !Number.isSafeInteger(w) ||
    !Number.isSafeInteger(h) ||
    w <= 0 ||
    h <= 0 ||
    !Number.isFinite(rect.x0) ||
    !Number.isFinite(rect.z0) ||
    !Number.isFinite(level)
  )
    throw Error("Shore needs positive whole samples per metre and valid bounds");
  if (sdf && (sdf.height !== h || sdf.sdf.length !== w * h || !(sdf.range[1] > sdf.range[0])))
    throw Error("Invalid signed distance grid");
  if (!Number.isFinite(flowScale) || flowScale <= 0) throw Error("Invalid flow scale");
  const ground = source && groundOf(source, rect, density);
  const mask = new Uint8Array(w * h);
  const signed = new Float32Array(ground ? w * h : 0);
  let i = 0;
  const tex = bakeWaterMap(
    rect,
    w,
    (x, z) => {
      const below = ground ? level - ground(x, z) : MAP_DEPTH_RANGE;
      let depth = Math.min(MAP_DEPTH_RANGE, below);
      if (sdf) {
        const raw = sdf.sdf[i] ?? 0;
        depth = sdf.sdf instanceof Uint8Array ? T.MathUtils.lerp(...sdf.range, raw / 255) : raw;
      }
      if (!Number.isFinite(depth)) throw Error("Invalid shore sample");
      if (ground) signed[i] = below;
      mask[i++] = sdf
        ? Math.round(255 * T.MathUtils.clamp((depth + 4) / 32, 0, 1))
        : Number(depth > 0);
      const [u, v] = options.flow?.(x, z) ?? [0, 0];
      const sun = options.shade?.(x, z) ?? 1;
      if (![u, v, sun].every(Number.isFinite) || Math.max(Math.abs(u), Math.abs(v)) > flowScale)
        throw Error("Invalid flow or shade sample");
      return { depth, flowX: u / flowScale, flowZ: v / flowScale, sun };
    },
    h,
  );
  const job = { mask, width: w, density, ...(ground ? { depth: signed } : {}) };
  const d = sdf ? mask : await transform(job, options.worker?.());
  const shore = new T.DataTexture(shoreField(d, w, density), w, h, T.RGBAFormat);
  shore.magFilter = shore.minFilter = T.LinearFilter;
  shore.needsUpdate = true;
  return {
    tex,
    shore,
    cpu: WaterMapCPU.fromTexture(tex, rect, MAP_DEPTH_RANGE),
    dispose() {
      tex.dispose();
      shore.dispose();
    },
  };
}
