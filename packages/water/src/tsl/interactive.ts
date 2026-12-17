import {
  Fn,
  float,
  instanceIndex,
  int,
  ivec2,
  Loop,
  smoothstep,
  texture,
  textureLoad,
  textureStore,
  uniform,
  uniformArray,
  vec2,
  vec4,
} from "three/tsl";
import {
  HalfFloatType,
  type Node,
  StorageTexture,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGPURenderer,
} from "three/webgpu";
import { capacity, type PatchInputs } from "../core/interactive.js";
import { width } from "../core/rippleSamples.js";
import type { MapRect } from "../core/waterMap.js";

// DOM typings expose GPUDevice before the WebGPU flag globals.
declare const GPUBufferUsage: { readonly COPY_DST: number; readonly MAP_READ: number };
declare const GPUMapMode: { readonly READ: number };

// One invocation per texel. RG holds height and per-tick velocity (2 marks
// a solid), BA holds the last centred gradient, as in the WebGL2 pass.
export class InteractiveField {
  private readonly centre = uniform(new Vector2());
  private readonly shift = uniform(new Vector2());
  private readonly rect = uniform(new Vector3());
  private readonly count = uniform(0, "int");
  private readonly solids = uniform(0, "int");
  private readonly sources = Array.from({ length: capacity * 3 }, () => new Vector4());
  private readonly obstacles = Array.from({ length: capacity }, () => new Vector4());
  private readonly fields;
  private readonly passes;
  private readonly surface;
  private index = 0;

  constructor(
    readonly inputs: PatchInputs,
    bounds: MapRect,
    shore: { value: Texture | null },
  ) {
    const { resolution: n, cell, courant2 } = inputs.grid;
    const make = () => {
      const t = new StorageTexture(n, n);
      t.type = HalfFloatType;
      return t;
    };
    this.fields = [make(), make()] as const;
    this.surface = texture(this.fields[0]);
    const src = uniformArray(this.sources, "vec4" as const);
    const obs = uniformArray(this.obstacles, "vec4" as const);
    const sdf = texture();
    this.shore = () => {
      if (shore.value) sdf.value = shore.value;
    };
    const pass = (read: StorageTexture, write: StorageTexture) =>
      Fn(() => {
        const id = int(instanceIndex);
        const xy = ivec2(id.mod(int(n)), id.div(int(n)));
        const offset = vec2(xy).add(0.5 - n / 2);
        const world = this.centre.add(offset.mul(cell));
        const uv = world.sub(vec2(bounds.x0, bounds.z0)).div(vec2(bounds.sizeX, bounds.sizeZ));
        const solid = uv
          .sub(0.5)
          .abs()
          .lessThanEqual(0.5)
          .all()
          .and(sdf.sample(uv).level(float(0)).r.lessThan(0.125))
          .toVar();
        Loop(this.solids, ({ i }) => {
          const o = obs.element(i);
          const d = world.sub(o.xy);
          solid.assign(solid.or(d.dot(d).lessThanEqual(o.z.mul(o.z))));
        });
        const p = xy.add(ivec2(this.shift));
        const state = (x: number, z: number) => {
          const q = p.add(ivec2(x, z));
          const inside = vec2(q).greaterThanEqual(0).all().and(vec2(q).lessThan(n).all());
          return inside.select(textureLoad(read, q).rg, vec2(0));
        };
        const s = state(0, 0);
        const h = s.x;
        const height = (x: number, z: number) => {
          const a = state(x, z);
          return a.y.greaterThan(1).select(h, a.x);
        };
        const l = height(-1, 0),
          r = height(1, 0),
          b = height(0, -1),
          t = height(0, 1);
        const lap = l.add(r).add(b).add(t).sub(h.mul(4));
        const edge = smoothstep(0.78, 1, offset.length().mul(2 / n));
        const v = s.y
          .greaterThan(1)
          .select(0, s.y)
          .add(lap.mul(courant2))
          .mul(float(0.985).sub(edge.mul(0.35)))
          .clamp(-0.25, 0.25);
        const impulse = float(0).toVar();
        Loop(this.count, ({ i }) => {
          const a = src.element(i);
          const d = world.sub(a.xy).div(a.z);
          const k = d.dot(d).oneMinus().max(0);
          impulse.addAssign(a.w.mul(k).mul(k));
        });
        const next = h
          .add(lap.mul(0.013))
          .add(v)
          .add(impulse)
          .mul(float(0.999).sub(edge.mul(0.2)))
          .clamp(-0.45, 0.45);
        const grad = vec2(r.sub(l), t.sub(b)).mul(0.5 / cell);
        textureStore(write, xy, solid.select(vec4(0, 2, 0, 0), vec4(next, v, grad))).toWriteOnly();
      })().compute(n * n);
    const [a, b] = this.fields;
    this.passes = [pass(a, b), pass(b, a)] as const;
  }
  private readonly shore: () => void;
  get read() {
    return this.fields[this.index] as StorageTexture;
  }
  sample(p: Node<"vec2">) {
    const d = p.sub(this.rect.xy).mul(this.rect.z);
    const f = this.rect.z.greaterThan(0).select(smoothstep(0.34, 0.49, d.length()).oneMinus(), 0);
    const s = this.surface.sample(d.add(0.5)).level(float(0));
    return vec4(s.r, s.ba, 1).mul(f);
  }
  update(renderer: WebGPURenderer, dt: number) {
    this.shore();
    this.inputs.advance(dt, (s) => {
      this.centre.value.set(s.x, s.z);
      this.shift.value.set(s.shiftX, s.shiftZ);
      this.count.value = s.count;
      this.solids.value = s.solids;
      for (let i = 0; i < s.count; i++) this.sources[i]?.fromArray(s.sources, i * 4);
      for (let i = 0; i < s.solids; i++) this.obstacles[i]?.fromArray(s.obstacles, i * 4);
      renderer.compute(this.index === 0 ? this.passes[0] : this.passes[1]);
      this.index = 1 - this.index;
      this.surface.value = this.read;
      this.rect.value.set(s.x, s.z, 1 / this.inputs.grid.size);
    });
    void this.inputs.samples?.request(async (offset) => {
      // StorageTexture has no RenderTarget wrapper. Copy its centre directly
      // into a mapped staging buffer with WebGPU's 256-byte row alignment.
      const backend = renderer.backend as unknown as {
        device: GPUDevice;
        get(texture: StorageTexture): { texture: GPUTexture };
      };
      const device = backend.device;
      const pitch = 256;
      const buffer = device.createBuffer({
        size: pitch * width,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      try {
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer(
          { texture: backend.get(this.read).texture, origin: [offset, offset] },
          { buffer, bytesPerRow: pitch },
          [width, width],
        );
        device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const mapped = new Uint16Array(buffer.getMappedRange());
        const data = new Uint16Array(width * width * 4);
        for (let i = 0; i < width; i++) {
          const start = (i * pitch) / 2;
          data.set(mapped.subarray(start, start + width * 4), i * width * 4);
        }
        return data;
      } finally {
        buffer.destroy();
      }
    });
  }
  dispose() {
    this.inputs.samples?.dispose();
    for (const pass of this.passes) pass.dispose();
    for (const field of this.fields) field.dispose();
  }
}
