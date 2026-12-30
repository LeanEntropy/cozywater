import {
  Fn,
  float,
  instanceIndex,
  int,
  ivec2,
  mix,
  texture,
  textureLoad,
  textureStore,
  uniform,
  vec4,
} from "three/tsl";
import {
  type DataTexture,
  HalfFloatType,
  type Node,
  StorageTexture,
  type Texture,
  type WebGPURenderer,
} from "three/webgpu";
import type { MovingLevel } from "../core/movingLevel.js";
import { MAP_DEPTH_RANGE } from "../core/waterMap.js";

function build(
  [width, height]: readonly [number, number],
  [ground, still, key]: readonly [Texture, Texture, Texture],
  level: Node<"float">,
  blend: Node<"float">,
) {
  const make = () => {
    const t = new StorageTexture(width, height);
    t.type = HalfFloatType;
    return t;
  };
  const depth = make(),
    shore = make();
  const bed = texture(ground),
    base = texture(still),
    low = texture(key),
    high = texture(key);
  // Nodes with the same texture share a binding for good, and at rest both keys are the same one.
  high.mergeable = false;
  const pass = Fn(() => {
    const id = int(instanceIndex);
    const p = ivec2(id.mod(int(width)), id.div(int(width)));
    const deep = textureLoad(bed, p).r.add(level).div(MAP_DEPTH_RANGE);
    textureStore(
      depth,
      p,
      vec4(deep.clamp(float(0), float(1)), textureLoad(base, p).gba),
    ).toWriteOnly();
    textureStore(shore, p, mix(textureLoad(low, p), textureLoad(high, p), blend)).toWriteOnly();
  })().compute(width * height);
  return { depth, shore, bed, base, low, high, pass };
}

/** The depth and shore maps at the level of the frame, computed again only when it changes.
 * Compute twin of webgl2/levelMaps.ts. */
export class LevelMaps {
  private readonly level = uniform(0);
  private readonly blend = uniform(0);
  private built: ReturnType<typeof build> | undefined;
  private revision = -1;
  constructor(private readonly moving: MovingLevel) {}
  /** The two maps, or nothing while the baked ones are still right. */
  update(renderer: WebGPURenderer, base: DataTexture) {
    const { moving } = this;
    const { low, high, ground } = moving;
    if (!low || !high || !ground || this.revision === moving.revision) return;
    this.revision = moving.revision;
    const { width, height } = ground.texture.image;
    const size = this.built?.depth;
    if (size?.width !== width || size.height !== height) {
      this.release();
      this.built = build(
        [width, height],
        [ground.texture, base, low.texture],
        this.level,
        this.blend,
      );
    }
    const built = this.built as ReturnType<typeof build>;
    built.bed.value = ground.texture;
    built.base.value = base;
    built.low.value = low.texture;
    built.high.value = high.texture;
    this.level.value = moving.level;
    this.blend.value = moving.blend;
    renderer.compute(built.pass);
    // The contact rings read the direction of the shore on the CPU.
    built.shore.userData.shore = low.texture;
    return built;
  }
  private release() {
    this.built?.pass.dispose();
    this.built?.depth.dispose();
    this.built?.shore.dispose();
  }
  dispose() {
    this.release();
  }
}
