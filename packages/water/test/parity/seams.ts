import { DataTexture, RedFormat, WebGLRenderer } from "three";
import { WebGPURenderer } from "three/webgpu";
import type { WakeState } from "../../src/core/wakeState.js";
import { WakeField as GPUField } from "../../src/tsl/wakeField.js";
import { WakeField as GLField } from "../../src/webgl2/wakeField.js";
import { type BoatPose, type SeamScene, STEP, seamScenes, straightAt } from "./paths.js";
import {
  countTears,
  decode,
  frameChange,
  HULL,
  RES,
  skipMask,
  TEAR,
  type Tears,
  WINDOW,
} from "./seamMetric.js";

export type Backend = "webgl2" | "webgpu";
/** Width (m) of the magnified field that tells a tear from a steep slope. */
const ZOOM = 0.15;

interface Rig {
  adapter: string;
  field: WakeState;
  capture(x: number, z: number, t: number): Promise<Uint16Array<ArrayBuffer>>;
  dispose(): void;
}

function footprint() {
  const texture = new DataTexture(new Uint8Array([255]), 1, 1, RedFormat);
  texture.needsUpdate = true;
  return texture;
}

function webgl(): Rig {
  const renderer = new WebGLRenderer({ powerPreference: "high-performance" });
  const gl = renderer.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const mask = footprint();
  const field = new GLField(mask, WINDOW, RES);
  return {
    adapter: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    field,
    async capture(x, z, t) {
      field.render(renderer, x, z, t);
      const data = new Uint16Array(RES * RES * 4);
      renderer.readRenderTargetPixels(field.target, 0, 0, RES, RES, data);
      if (gl.getError()) throw Error("WebGL error while reading the wake field");
      return data;
    },
    dispose() {
      for (const item of [field, mask, renderer]) item.dispose();
    },
  };
}

/** Describe the native adapter. Throws when three.js fell back to WebGL2 or to software. */
export function nativeAdapter(renderer: WebGPURenderer): string {
  const backend = renderer.backend as unknown as {
    isWebGPUBackend?: boolean;
    device: { adapterInfo: GPUAdapterInfo };
  };
  if (!backend.isWebGPUBackend) throw Error("Native WebGPU required");
  const { vendor, architecture, device, description, isFallbackAdapter } =
    backend.device.adapterInfo;
  if (isFallbackAdapter) throw Error("Software WebGPU adapter");
  return [vendor, architecture, device, description].filter(Boolean).join(" ");
}

async function webgpu(): Promise<Rig> {
  const renderer = new WebGPURenderer({ powerPreference: "high-performance" });
  await renderer.init();
  const adapter = nativeAdapter(renderer);
  const mask = footprint();
  const field = new GPUField(mask, RES, WINDOW);
  return {
    adapter,
    field,
    async capture(x, z, t) {
      field.render(renderer, x, z, t);
      const raw = await renderer.readRenderTargetPixelsAsync(field.target, 0, 0, RES, RES);
      return new Uint16Array(new Uint16Array(raw.buffer, raw.byteOffset, RES * RES * 4));
    },
    dispose() {
      for (const item of [field, mask, renderer]) item.dispose();
    },
  };
}

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

async function save(path: string, body: Blob) {
  const response = await fetch(`/save/${path}`, { method: "PUT", body });
  if (!response.ok) throw Error(`Could not save ${path}`);
}

/** Half-scale picture of the slope (grey, lit from +x and +z), with every tear in red. */
function picture(data: Uint16Array, tears: number[]): Promise<Blob> {
  const size = RES / 2;
  const image = new ImageData(size, size);
  for (let k = 0; k < size * size; k++) {
    const q = 4 * (2 * Math.floor(k / size) * RES + 2 * (k % size));
    const value = 128 + 420 * (decode(data[q]) + decode(data[q + 1]));
    image.data.set([value, value, value, 255], 4 * k);
  }
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d");
  if (!context) throw Error("Missing 2D canvas");
  context.putImageData(image, 0, 0);
  context.fillStyle = "#ff2020";
  for (const k of tears) context.fillRect((k % RES) / 2 - 1, Math.floor(k / RES) / 2 - 1, 2, 2);
  return canvas.convertToBlob();
}

function advance(field: WakeState, pose: BoatPose, x: number, z: number) {
  const source = { ...pose, ...HULL, id: "boat", reserved: true, strength: 1 };
  field.setSources([{ ...source, footprint: "box" }], STEP, x, z);
}

/** Refuse a capture that does not show the full-strength wake of the boat. */
function verify(field: WakeState, pose: BoatPose, name: string) {
  const [drawn, ...others] = field.drawn;
  const speed = field.inputs.uTrail.value[0]?.w ?? NaN;
  if (drawn?.id !== "boat" || drawn.strength !== 1 || others.length)
    throw Error(`${name}: wrong wake owner`);
  if (field.inputs.uTrailHull.value.w !== 0 || field.inputs.uTrailHull.value.z !== 1)
    throw Error(`${name}: the trail belongs to another slot`);
  if (Math.abs(speed - pose.speed) > 1e-6) throw Error(`${name}: wrong speed ${speed}`);
  if (field.trailCount < 3) throw Error(`${name}: trail of ${field.trailCount} points`);
}

export interface Capture extends Tears {
  frame: number;
  trail: number;
  speed: number;
  /** Largest step left once the worst spot is magnified to 0.07 mm texels. */
  zoomed?: number;
  sha256: string;
}

async function run(rig: Rig, scene: SeamScene, folder: string | null) {
  const { field } = rig;
  const captures: Capture[] = [];
  // One pair of consecutive frames, with the field centre held still.
  let change = 0;
  let held: { data: Uint16Array; mask: Uint8Array; x: number; z: number } | undefined;
  field.clearTrail();
  field.setSources([]);
  for (const [frame, pose] of scene.poses.entries()) {
    const x = scene.follow ? pose.x : 0,
      z = scene.follow ? pose.z : 0;
    advance(field, pose, x, z);
    if (held) {
      const next = await rig.capture(held.x, held.z, frame * STEP);
      change = frameChange(held.data, next, held.mask);
      held = undefined;
    }
    if (!scene.captures.includes(frame)) continue;
    const label = `${scene.name} frame ${frame}`;
    verify(field, pose, label);
    const time = frame * STEP;
    const data = await rig.capture(x, z, time);
    const mask = skipMask(field, pose);
    const marks: number[] = [];
    const tears = countTears(data, mask, field.rect, (k) => marks.push(k));
    const result: Capture = {
      frame,
      trail: field.trailCount,
      speed: pose.speed,
      ...tears,
      sha256: hex(await crypto.subtle.digest("SHA-256", data)),
    };
    if (scene.kind !== "random") {
      field.rect.z = ZOOM;
      const near = await rig.capture(tears.worst.x, tears.worst.z, time);
      field.rect.z = WINDOW;
      const steps = countTears(near, new Uint8Array(RES * RES), field.rect);
      result.zoomed = Math.max(steps.maxSlope, steps.maxFoam);
      if (folder) {
        const packed = new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"));
        const file = `${folder}/${scene.name}-${frame}`;
        await save(`${file}.rgba16f.gz`, await new Response(packed).blob());
        await save(`${file}.png`, await picture(data, marks));
      }
    }
    captures.push(result);
    if (frame === scene.captures[2]) held = { data, mask, x, z };
  }
  return { name: scene.name, kind: scene.kind, change, captures };
}

/** Tear a straight wake on purpose, inside the real shader: collapse one trail segment so the
 * age jumps by its whole duration across a single line. Only that line may be reported. */
async function injected(rig: Rig) {
  const scene = straightAt(5.6, 5, -14);
  const { field } = rig;
  field.clearTrail();
  field.setSources([]);
  const last = scene.poses[300];
  if (!last) throw Error("Missing pose");
  for (const pose of scene.poses.slice(0, 301)) advance(field, pose, 0, 0);
  verify(field, last, "injected tear");
  const mask = skipMask(field, last);
  const before = countTears(await rig.capture(0, 0, 5), mask, field.rect);
  const [moved, onto] = field.inputs.uTrail.value.slice(4, 6);
  if (!moved || !onto) throw Error("Missing trail points");
  moved.x = onto.x;
  moved.y = onto.y;
  let stray = 0;
  const line = ((onto.x - field.rect.x) / WINDOW + 0.5) * RES;
  const after = countTears(await rig.capture(0, 0, 5), mask, field.rect, (k) => {
    if (Math.abs((k % RES) + 0.5 - line) > 2) stray++;
  });
  return { before: before.pairs, after: after.pairs, stray, step: after.maxSlope };
}

/** Steps just over and just under the limit, in an otherwise empty field. */
function threshold() {
  const count = (bits: number) => {
    const data = new Uint16Array(RES * RES * 4);
    for (let k = 0; k < RES * RES; k++) if (k % RES >= RES / 2) data[4 * k] = bits;
    return countTears(data, new Uint8Array(RES * RES), { x: 0, y: 0 }).pairs;
  };
  const bits = half(TEAR);
  return { rows: RES - 2 * Math.ceil(RES * 0.1), over: count(bits + 8), under: count(bits - 8) };
}
/** Nearest half-float below a value, found by search because the decoder is a table. */
function half(value: number) {
  let bits = 0;
  while (decode(bits + 1) <= value) bits++;
  return bits;
}

export async function seams(backend: Backend, folder: string | null) {
  const rig = backend === "webgl2" ? webgl() : await webgpu();
  try {
    const checks = { threshold: threshold(), injected: await injected(rig) };
    const scenes = [];
    for (const scene of seamScenes()) scenes.push(await run(rig, scene, folder));
    return { backend, adapter: rig.adapter, checks, scenes };
  } finally {
    rig.dispose();
  }
}
