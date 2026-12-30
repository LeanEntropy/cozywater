import * as T from "three";
import { shoreDistance, shoreField } from "../core/shoreDistance.js";
import {
  bakeWaterMap,
  MAP_DEPTH_RANGE,
  type MapRect,
  WaterMapCPU,
  type WaterMapSample,
} from "../core/waterMap.js";

function cells(rect: MapRect) {
  const { sizeX: w, sizeZ: h } = rect;
  if (
    !Number.isSafeInteger(w) ||
    !Number.isSafeInteger(h) ||
    w <= 0 ||
    h <= 0 ||
    !Number.isFinite(rect.x0) ||
    !Number.isFinite(rect.z0)
  )
    throw Error("Invalid water bounds");
  return w * h;
}
// Format v1: RGBA map followed by one and two samples per metre of signed distance. Negative
// depths on dry land place the waterline between the samples. Clamped to 0 it follows them.
export function bakeWaterMaps(
  rect: MapRect,
  sample: (x: number, z: number) => WaterMapSample,
  wetAt = (x: number, z: number) => sample(x, z).depth > 0,
) {
  const depth = new Float32Array(cells(rect));
  let next = 0;
  const record = (x: number, z: number) => {
    const s = sample(x, z);
    depth[next++] = s.depth;
    return s;
  };
  const tex = bakeWaterMap(rect, rect.sizeX, record, rect.sizeZ);
  // One release blob for both resolutions. Refine the wet boundary only.
  const w = rect.sizeX,
    h = rect.sizeZ,
    n = w * h;
  const bytes = new Uint8Array(9 * n);
  bytes.set(tex.image.data as Uint8Array);
  const wet = new Uint8Array(n);
  for (let i = 0; i < n; i++) wet[i] = Number((depth[i] ?? 0) > 0);
  const base = shoreDistance(wet, w, 1, depth);
  bytes.set(base, 4 * n);
  const fine = new Uint8Array(n * 4),
    fineDepth = new Float32Array(n * 4).fill(NaN);
  for (let j = 0; j < h * 2; j++)
    for (let i = 0; i < w * 2; i++) {
      const k = (j >> 1) * w + (i >> 1);
      const o = j * w * 2 + i;
      fine[o] = wet[k] ?? 0;
      if (Math.abs((base[k] ?? 0) - 32) >= 16) continue;
      const x = rect.x0 + (i + 0.5) / 2,
        z = rect.z0 + (j + 0.5) / 2;
      fine[o] = Number(wetAt(x, z));
      fineDepth[o] = sample(x, z).depth;
    }
  bytes.set(shoreDistance(fine, w * 2, 0.5, fineDepth), 5 * n);
  return bytes;
}

/** Binary for a { baked: url } source, usable in workers and Node. */
export async function gzipBake(data: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function fetchBake(url: string) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw Error("Missing water map");
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export function workerBake(worker: Worker) {
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    worker.onmessageerror = () => {
      worker.terminate();
      reject(Error("Unreadable water map"));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(Error(e.message));
    };
    worker.onmessage = ({ data }) => {
      worker.terminate();
      resolve(data);
    };
  });
}

export function decodeBake(data: Uint8Array, rect: MapRect, res: number) {
  const n = cells(rect);
  if (res !== 1 && res !== 2) throw Error("Invalid shore resolution");
  if (data.length !== n * 9) throw Error("Invalid water map");
  const shore = new T.DataTexture(
    shoreField(
      res === 1 ? data.subarray(4 * n, 5 * n) : data.subarray(5 * n),
      rect.sizeX * res,
      res,
    ),
    rect.sizeX * res,
    rect.sizeZ * res,
    T.RGBAFormat,
  );
  shore.magFilter = shore.minFilter = T.LinearFilter;
  shore.needsUpdate = true;

  const tex = new T.DataTexture(data.slice(0, 4 * n), rect.sizeX, rect.sizeZ);
  tex.magFilter = tex.minFilter = T.LinearFilter;
  tex.needsUpdate = true;

  return {
    shore,
    tex,
    cpu: WaterMapCPU.fromTexture(tex, rect, MAP_DEPTH_RANGE),
    dispose() {
      tex.dispose();
      shore.dispose();
    },
  };
}
