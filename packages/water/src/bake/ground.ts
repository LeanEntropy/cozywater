import * as T from "three";
import { shoreField } from "../core/shoreDistance.js";
import type { MapRect } from "../core/waterMap.js";
import { type BakeOptions, distanceJob, groundOf, runJob } from "./sources.js";

/** Longest stretch (ms) of reading the ground in one go. */
const SLICE = 4;
/** Missing terrain is open water at every level. */
const ABYSS = 1000;

/** Reads the ground, flow and shade of every sample in slices, so a running game keeps drawing.
 * Returns the bake options with the finished samples in place of the functions. */
export async function readGround(rect: MapRect, options: BakeOptions, density: number) {
  const { source, flow, shade } = options;
  const ground = source && groundOf(source, rect, density);
  if (!ground) return { options, heights: undefined };
  const w = rect.sizeX * density,
    h = rect.sizeZ * density;
  const heights = new Float32Array(w * h),
    stream = new Float64Array(flow ? 2 * w * h : 0),
    sun = new Float32Array(shade ? w * h : 0);
  let start = performance.now();
  for (let j = 0; j < h; j++) {
    if (performance.now() - start > SLICE) {
      await new Promise((next) => setTimeout(next));
      start = performance.now();
    }
    const z = rect.z0 + (j + 0.5) / density;
    for (let i = 0; i < w; i++) {
      const x = rect.x0 + (i + 0.5) / density,
        k = j * w + i;
      heights[k] = ground(x, z);
      if (flow) stream.set(flow(x, z), 2 * k);
      if (shade) sun[k] = shade(x, z);
    }
  }
  const at = (x: number, z: number) =>
    Math.floor((z - rect.z0) * density) * w + Math.floor((x - rect.x0) * density);
  const read: BakeOptions = {
    ...options,
    source: { heightmap: (x, z) => heights[at(x, z)] ?? 0, resolution: 1 / density },
    ...(flow && {
      flow: (x: number, z: number): [number, number] => {
        const k = 2 * at(x, z);
        return [stream[k] ?? 0, stream[k + 1] ?? 0];
      },
    }),
    ...(shade && { shade: (x: number, z: number) => sun[at(x, z)] ?? 1 }),
  };
  return { options: read, heights };
}

/** The ground under a changing level: depths for the maps and shore fields baked in a worker. */
export class LevelGround {
  /** Depth (m) of every sample at level 0, negative above it. */
  readonly bed: Float32Array<ArrayBuffer>;
  readonly texture: T.DataTexture;
  private worker: Worker | undefined;
  private last: Promise<unknown> = Promise.resolve();
  constructor(
    heights: Float32Array,
    readonly width: number,
    private readonly density: number,
    private readonly start?: () => Worker,
  ) {
    this.bed = Float32Array.from(heights, (y) => Math.min(ABYSS, -y));
    const rows = heights.length / width;
    this.texture = new T.DataTexture(this.bed, width, rows, T.RedFormat, T.FloatType);
    this.texture.needsUpdate = true;
  }
  /** The shore field at a level. One bake at a time, as the worker's answers carry no name. */
  bake(level: number) {
    const next = this.last.then(() => this.run(level));
    this.last = next.catch(() => {});
    return next;
  }
  private async run(level: number) {
    const { width, density } = this;
    const depth = this.bed.map((d) => d + level);
    const mask = Uint8Array.from(depth, (d) => Number(d > 0));
    const job = { mask, width, density, depth, field: true };
    this.worker ??= this.start?.();
    const result = this.worker ? await runJob(job, this.worker) : distanceJob(job);
    // A worker built for an older version returns the plain distance.
    return result.length === this.bed.length ? shoreField(result, width, density) : result;
  }
  dispose() {
    this.worker?.terminate();
    this.worker = undefined;
    this.texture.dispose();
  }
}
