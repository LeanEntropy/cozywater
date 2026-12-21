import {
  dFdx,
  dFdy,
  Fn,
  float,
  If,
  instanceIndex,
  int,
  ivec2,
  mix,
  smoothstep,
  step,
  texture,
  textureStore,
  uniform,
  vec2,
  vec4,
} from "three/tsl";
import {
  DataTexture,
  HalfFloatType,
  type Node,
  StorageTexture,
  type TextureNode,
  Vector2,
  Vector4,
  type WebGPURenderer,
} from "three/webgpu";
import {
  FOAM_HOLD,
  FOAM_KEEP,
  FOAM_LIFE,
  FOAM_REST,
  FOAM_WINDOW,
  FoamClock,
  type FoamStep,
  LACE_TILES,
} from "../core/foamMap.js";
import type { WaterPoint } from "../core/interactive.js";
import { MAP_DEPTH_RANGE, type MapRect } from "../core/waterMap.js";
import type { shoreline } from "./shore.js";

type Scalar = Node<"float">;
type Point = Node<"vec2">;

/** Reads the carried foam. TSL twin of carriedFoam and foamLace in webgl2/swash.ts. */
export function foamReader(foam: TextureNode) {
  const blank = new DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const map = texture(blank);
  /** centre x, centre z, 1/size, how much of the wash the map draws */
  const rect = uniform(new Vector4(0, 0, 1, 0));
  return {
    map,
    rect,
    /** Fresh foam, residue and carried offset (m); known fades to 0 at the edge of the map. */
    carried(p: Point) {
      const d = p.sub(rect.xy).mul(rect.z).toVar();
      const known = smoothstep(0.42, 0.49, d.x.abs().max(d.y.abs())).oneMinus();
      // Variables, so the lookup is not repeated for every use.
      return { at: map.sample(d.add(0.5)).level(float(0)).toVar(), known };
    },
    /** Foam covering the share d of the surface: x opacity, y shade (webgl2/swash.ts). */
    lace(where: Point, dx: Point, dy: Point, share: Scalar, sunDir: Node<"vec3">) {
      const at = where.toVar(),
        d = share.toVar();
      const [big, small] = LACE_TILES;
      const turned = vec2(at.dot(vec2(0.8, -0.6)), at.dot(vec2(0.6, 0.8)));
      const wide = dx.length().add(1e-6),
        tall = dy.length().add(1e-6);
      const lod = wide.mul(tall).sqrt().mul(256).log2().toVar();
      const strand = (p: Point) => foam.sample(p.div(big)).level(lod.sub(Math.log2(big))).a;
      const strands = strand(at).toVar();
      const web = foam.sample(turned.div(small)).level(lod.sub(Math.log2(small))).a;
      // The strands only wear down so far. From there they fade as a whole, still joined.
      const h = strands
        .mul(0.6)
        .add(web.mul(0.4))
        .sub(0.5)
        .mul(1.3)
        .add(d.mul(0.67))
        .sub(0.5 - 0.24);
      // Where a pixel spans many holes the threshold widens into plain coverage.
      const blur = smoothstep(0.02, 0.35, wide.max(tall)).toVar();
      const body = smoothstep(mix(-0.05, -0.4, blur), mix(0.28, 0.62, blur), h).toVar();
      const sun = sunDir.xz.add(1e-5).normalize();
      const rise = float(0).toVar();
      If(blur.lessThan(1), () => {
        rise.assign(strands.sub(strand(at.add(sun.mul(0.018)))));
      });
      return vec2(
        body.mul(smoothstep(0, 0.75, d)).mul(0.95),
        body.mul(0.16).add(0.84).add(rise.mul(0.5).clamp(-0.14, 0.14).mul(blur.oneMinus())),
      );
    },
    /** Light on the foam: the sky from above, and the sun even when it stands low. */
    light(body: Node<"vec3">, sun: Node<"vec3">, sunDir: Node<"vec3">, open: Scalar) {
      return body.mul(0.84).add(
        sun
          .mul(open)
          .mul(sunDir.y.max(0).mul(0.2).add(0.075))
          .mul(smoothstep(-0.02, 0.06, sunDir.y)),
      );
    },
    /** Foam on the water surface itself: opacity and shade. */
    surface(
      p: Point,
      sd: Scalar,
      depth: Scalar,
      crest: Scalar,
      eye: Scalar,
      reach: Scalar,
      sunDir: Node<"vec3">,
    ) {
      const dx = dFdx(p).toVar(),
        dy = dFdy(p).toVar();
      const torn = vec2(0, 1).toVar();
      If(rect.w.greaterThan(0).and(sd.lessThan(reach)).and(eye.lessThan(95)), () => {
        const { at: m, known } = this.carried(p);
        const d = mix(crest.min(1), m.r.add(m.g.mul(m.r.oneMinus())), known)
          .mul(smoothstep(30, 95, eye).oneMinus())
          .toVar();
        If(d.greaterThan(0.01), () => {
          const lace = this.lace(p.sub(m.ba), dx, dy, d, sunDir);
          torn.assign(vec2(lace.x.mul(rect.w).mul(smoothstep(0, 0.02, depth)), lace.y));
        });
      });
      return torn;
    },
    /** Back to an empty map, so a disposed one is never bound. */
    clear() {
      map.value = blank;
    },
    dispose() {
      blank.dispose();
    },
  };
}

/** The carried foam of one body of water. Compute twin of webgl2/foamMap.ts. */
export class FoamField {
  readonly clock: FoamClock;
  private readonly centre = uniform(new Vector2());
  private readonly from = uniform(new Vector2());
  private readonly dt = uniform(0);
  private readonly rate = uniform(0);
  private readonly cycles = uniform(0);
  private readonly seed = uniform(1);
  private readonly fields;
  private readonly passes;
  private index = 0;
  constructor(
    n: number,
    private readonly bands: ReturnType<typeof shoreline>,
    water: TextureNode,
    shore: TextureNode,
    b: MapRect,
  ) {
    this.clock = new FoamClock(n);
    const make = () => {
      const t = new StorageTexture(n, n);
      t.type = HalfFloatType;
      return t;
    };
    this.fields = [make(), make()] as const;
    const { dt } = this;
    const pass = (read: StorageTexture, write: StorageTexture) =>
      Fn(() => {
        const id = int(instanceIndex);
        const xy = ivec2(id.mod(int(n)), id.div(int(n)));
        const p = this.centre.add(
          vec2(xy)
            .add(0.5 - n / 2)
            .mul(FOAM_WINDOW / n),
        );
        const uv = p.sub(vec2(b.x0, b.z0)).div(vec2(b.sizeX, b.sizeZ));
        const bank = shore.sample(uv).level(float(0)).toVar();
        const sd = bank.r.mul(32).sub(4).toVar();
        const exposure = bank.a.mul(2).sub(1);
        const result = vec4(0).toVar();
        const run = bands.runLength;
        const inside = uv.sub(0.5).abs().lessThanEqual(0.5).all();
        If(
          inside.and(sd.lessThan(bands.reach)).and(sd.greaterThanEqual(run.mul(-1.6).sub(0.3))),
          () => {
            const depth = water.sample(uv).level(float(0)).r.mul(MAP_DEPTH_RANGE).toVar();
            const slope = bank.gb.mul(2).sub(1);
            const sea = slope.div(slope.length().max(0.2));
            const c = bands.surfClock(p, this.cycles);
            const crest = bands.surfFoam(sd, depth, exposure, c);
            const k = crest.psi.floor().toVar(),
              g = crest.psi.sub(k).toVar();
            // The sheet: the newest bore over this point sets its speed and its new foam.
            const inland = sd.negate().max(0);
            const water0 = step(0, sd),
              sand = step(sd, 0);
            let speed: Scalar = float(0),
              wet: Scalar = water0,
              born: Scalar = float(0),
              next: Scalar = float(0);
            for (const j of [2, 1, 0]) {
              const age = g.add(j);
              const energy = bands.boreEnergy(k.sub(j), c, exposure);
              const { front, peak } = bands.boreFront(age, energy);
              const ins = front.sub(inland);
              const over = sd
                .greaterThanEqual(0)
                .select(float(1), smoothstep(-0.05, 0.12, ins).mul(step(1e-4, front)));
              speed = mix(speed, bands.boreSpeed(age, energy, peak).mul(this.rate), over);
              wet = wet.max(over);
              next = next.max(step(age, peak).mul(smoothstep(-0.8, -0.3, ins)));
              born = born.max(
                over
                  .mul(smoothstep(-0.3, 0, sd.negate()))
                  .mul(smoothstep(0.06, 0.34, ins).oneMinus())
                  .mul(bands.runFoam(age, peak)),
              );
            }
            // Offshore the water only sways under each wave: forward below the crest, back in
            // the trough.
            const sway = bands
              .surf(p, sd, depth, exposure, this.cycles)
              .height.mul(float(9.81).div(depth.max(0.06)).sqrt())
              .mul(step(1e-6, sd));
            const move = sea
              .negate()
              .mul(mix(speed, sway, smoothstep(0, 4.5, sd)).clamp(-2.5, 2.5))
              .mul(dt)
              .toVar();
            const fresh = crest.born.mul(water0).max(born);
            const was = vec4(
              0,
              crest.left.mul(0.45).mul(water0).add(wet.mul(sand).mul(0.22)),
              0,
              0,
            ).toVar();
            const from = p.sub(move).sub(this.from).div(FOAM_WINDOW).add(0.5);
            If(this.seed.lessThan(0.5).and(from.sub(0.5).abs().lessThan(0.5).all()), () => {
              const map = texture(read);
              was.assign(map.sample(from).level(float(0)));
              // The lace hangs together up and down the beach, so it is never squeezed into
              // streaks.
              const pull = sea.mul(FOAM_HOLD.reach / FOAM_WINDOW);
              const below = map.sample(from.add(pull)).level(float(0)).ba.toVar();
              const around = below.add(map.sample(from.sub(pull)).level(float(0)).ba).mul(0.5);
              // Bare sand just ahead of an uprush takes over the offset of the water about to
              // cover it.
              const taken = next.mul(wet.oneMinus()).toVar();
              const own = dt
                .negate()
                .mul(mix(FOAM_HOLD.rate, FOAM_HOLD.ahead, taken))
                .exp();
              was.assign(vec4(was.rg, mix(mix(around, below, taken), was.ba, own)));
            });
            const left = was.r.mul(dt.div(-FOAM_LIFE.fresh).exp());
            const residue = was.g
              .mul(
                dt
                  .negate()
                  .div(mix(FOAM_LIFE.stranded, FOAM_LIFE.residue, wet))
                  .exp(),
              )
              .add(was.r.sub(left).mul(FOAM_KEEP))
              .min(1);
            const shown = smoothstep(0.02, 0.2, left.add(residue));
            const carried = was.ba.add(move).mul(
              dt
                .negate()
                .div(mix(FOAM_REST[1], FOAM_REST[0], shown))
                .exp(),
            );
            result.assign(vec4(left.max(fresh), residue, carried));
          },
        );
        textureStore(write, xy, result).toWriteOnly();
      })().compute(n * n);
    const [first, second] = this.fields;
    this.passes = [pass(first, second), pass(second, first)] as const;
  }
  /** Advance to the waves of this frame and publish the map at `weight`. */
  update(renderer: WebGPURenderer, dt: number, focus: WaterPoint, cycles: number, weight: number) {
    const { map, rect } = this.bands.carry;
    rect.value.w = weight;
    if (!(weight > 0)) {
      this.clock.reset();
      return;
    }
    this.clock.advance(dt, focus, cycles, (s: FoamStep) => {
      this.centre.value.set(s.x, s.z);
      this.from.value.set(s.fromX, s.fromZ);
      this.dt.value = s.dt;
      this.rate.value = s.rate;
      this.cycles.value = s.cycles;
      this.seed.value = s.seed ? 1 : 0;
      renderer.compute(this.index === 0 ? this.passes[0] : this.passes[1]);
      this.index = 1 - this.index;
      map.value = this.read;
      rect.value.set(s.x, s.z, 1 / FOAM_WINDOW, weight);
    });
  }
  get read() {
    return this.fields[this.index] as StorageTexture;
  }
  dispose() {
    this.bands.carry.rect.value.w = 0;
    this.bands.carry.clear();
    for (const pass of this.passes) pass.dispose();
    for (const field of this.fields) field.dispose();
  }
}
