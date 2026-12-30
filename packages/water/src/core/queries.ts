import * as T from "three";
import type { decodeBake } from "../bake/index.js";
import { LiveMapCPU, type MovingLevel } from "./movingLevel.js";
import { shoreAt } from "./shoreDistance.js";
import { swellHeight } from "./swell.js";
import {
  resolveBody,
  resolvedDepth,
  surfaceHeight,
  swellFade,
  validateBodies,
  type WaterBody,
  waterAt,
} from "./waterAt.js";
import type { MapRect } from "./waterMap.js";

export class WaterQueries {
  private bodies: WaterBody[] = [];
  private distance: ((x: number, z: number) => number) | undefined;
  private exposure: ((x: number, z: number) => number) | undefined;
  /** @hidden Internal sample cache owned by the active solver. */
  ripples: import("./rippleSamples.js").RippleSamples | undefined;
  time = 0;
  private readonly base: Omit<WaterBody, "depthAt" | "flowAt">;
  constructor(
    base: Omit<WaterBody, "depthAt" | "flowAt"> = {
      id: "water",
      priority: 0,
      level: 0,
      flowSpeed: () => 0,
      swellAmp: () => 0,
    },
  ) {
    this.base = base;
  }
  get ready() {
    return !!this.distance;
  }
  /** With `moving` the water follows a level that changes. */
  install(maps: ReturnType<typeof decodeBake>, rect: MapRect, moving?: MovingLevel) {
    if (this.ready) throw Error("Water map already installed");
    const { shore } = maps;
    const cpu = moving ? new LiveMapCPU(maps.cpu, moving) : maps.cpu;
    const body: WaterBody = {
      ...this.base,
      depthAt: (x, z) => cpu.sample(x, z).depth,
      flowAt: (x, z) => {
        const v = cpu.sample(x, z);
        return [v.flowX, v.flowZ];
      },
    };
    if (moving) Object.defineProperty(body, "level", { get: () => moving.level });
    this.addBody(body);
    const { data, width } = shore.image;
    const read = (x: number, z: number, channel: number) =>
      moving?.shoreAt(x, z, channel) ??
      shoreAt(data as Uint8Array, width, x - rect.x0, z - rect.z0, rect.sizeX / width, 4, channel);
    this.distance = (x, z) => read(x, z, 0);
    // The bank curvature in A, decoded like the shaders' bank.w (-1 cove .. 1 headland).
    this.exposure = (x, z) => ((read(x, z, 3) + 4) / 32) * 2 - 1;
  }
  /** @hidden The shore map's exposure (-1 sheltered .. 1 exposed) of the base water. */
  exposureAt(x: number, z: number) {
    if (!this.exposure) throw Error("Water map not ready");
    return this.exposure(x, z);
  }
  clear() {
    this.bodies = [];
    this.distance = this.exposure = undefined;
  }
  addBody(body: WaterBody) {
    validateBodies([...this.bodies, body]);
    this.bodies.push(body);
    let active = true;
    return {
      remove: () => {
        if (active) this.bodies = this.bodies.filter((b) => b !== body);
        active = false;
      },
    };
  }
  sample(x: number, z: number, t = this.time) {
    const sample = waterAt(this.bodies, x, z, t);
    if (this.ripples && sample.body && t === this.time) sample.height += this.ripples.height(x, z);
    return sample;
  }
  heightAt(x: number, z: number) {
    const body = resolveBody(this.bodies, x, z);
    if (!body) return Number.NEGATIVE_INFINITY;
    const height = surfaceHeight(body, x, z, this.time, resolvedDepth);
    return this.ripples ? height + this.ripples.height(x, z) : height;
  }
  depthAt(x: number, z: number) {
    return this.sample(x, z).depth;
  }
  shoreDistanceAt(x: number, z: number) {
    if (!this.distance) throw Error("Water map not ready");
    return this.distance(x, z);
  }
  normalAt(x: number, z: number, out = new T.Vector3()) {
    const center = this.sample(x, z);
    if (!center.body) return out.set(0, 1, 0);
    const h = (a: number, b: number) => {
      const v = this.sample(a, b);
      return v.body === center.body ? v.height : center.height;
    };
    const d = 0.01;
    return out.set(h(x - d, z) - h(x + d, z), 2 * d, h(x, z - d) - h(x, z + d)).normalize();
  }
  velocityAt(x: number, z: number, out = new T.Vector2()) {
    const b = resolveBody(this.bodies, x, z);
    if (!b) return out.set(0, 0);
    const depth = resolvedDepth;
    const [u, v] = b.flowAt(x, z);
    out.set(u, v).multiplyScalar(b.flowSpeed());
    const amp = b.swellAmp() * swellFade(depth, ...(b.swellFade?.() ?? [1.5, 8]));
    swellHeight(x, z, this.time, amp, b.swellWaves?.(), out);
    return out;
  }
}
