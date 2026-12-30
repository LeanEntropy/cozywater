import {
  attribute,
  exp,
  Fn,
  float,
  If,
  mix,
  smoothstep,
  step,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  Color,
  type Node,
  NodeMaterial,
  OrthographicCamera,
  RenderTarget,
  type WebGPURenderer,
} from "three/webgpu";
import type { FoamFleet } from "../core/foamFleet.js";
import { FoamSheet, foamBlending, foamSampling } from "../core/foamGeometry.js";

type Scalar = Node<"float">;
type Point = Node<"vec2">;

const hash = (p: Point) => {
  const q = vec3(p.x, p.y, p.x).mul(0.1031).fract();
  const r = q.add(q.dot(q.yzx.add(33.33)));
  return r.x.add(r.y).mul(r.z).fract();
};
const noise = (p: Point) => {
  const i = p.floor().toVar(),
    d = p.sub(i);
  const f = d.mul(d).mul(d.mul(-2).add(3)).toVar();
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), f.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), f.x),
    f.y,
  );
};

/** TSL twin of FOAM_TRAIL_FRAGMENT (shaders/foamTrail.glsl.ts), which explains the steps. */
const streaks = (place: Node<"vec4">, look: Node<"vec4">) =>
  Fn(() => {
    const force = look.x,
      old = look.y.max(0),
      bow = look.y.negate().max(0),
      part = look.z;
    const p = vec2(place.w, place.z.mul(look.w).add(part.add(0.5).floor().mul(40))).toVar();
    const clumps = noise(p.mul(vec2(1.7, 2.8)).add(vec2(0, old.mul(1.6)))).toVar();
    const flecks = noise(p.mul(vec2(4.2, 8)).sub(vec2(old.mul(1.2), 0))).toVar();
    const fine = noise(p.mul(vec2(9, 15)).add(vec2(0, old.mul(2))));
    const torn = clumps
      .sub(0.5)
      .mul(0.7)
      .add(flecks.sub(0.5).mul(0.75))
      .add(fine.sub(0.5).mul(0.6))
      .toVar();
    const result = vec3(0).toVar();
    If(part.greaterThan(1.5), () => {
      const side = place.z.mul(look.w).div(old.mul(0.7).add(0.36));
      const churn = exp(side.mul(side).negate())
        .mul(exp(old.sub(0.13).max(0).mul(-8)))
        .mul(torn.mul(0.9).add(1))
        .toVar();
      result.assign(vec3(smoothstep(0.1, 1.05, churn).mul(0.95), churn.min(1), old.oneMinus()));
    }).Else(() => {
      const across = place.z.abs();
      const side = across
        .add(torn.mul(bow.mul(0.5).add(0.5)))
        .max(0)
        .toVar();
      const edge = smoothstep(0.8, 1, across).oneMinus().toVar();
      const holes = smoothstep(0.32, 0.8, old).mul(
        smoothstep(0.25, 0.7, flecks.mul(0.6).add(clumps.mul(0.4))),
      );
      const broken = bow.mul(smoothstep(0.4, 0.66, flecks.mul(0.6).add(fine.mul(0.4))));
      const left = holes
        .max(broken)
        .mul(-0.9)
        .add(1)
        .mul(smoothstep(0.34, 0.97, old).oneMinus())
        .toVar();
      const core: Scalar = exp(side.mul(side).mul(old.mul(8).add(5.5)).negate())
        .mul(torn.mul(0.6).add(1))
        .mul(left);
      const outward = place.z.mul(part.mul(2).sub(1)).add(torn.mul(0.25)).sub(0.72).toVar();
      const peel = exp(outward.mul(outward).mul(-90))
        .mul(0.55)
        .mul(smoothstep(0.1, 0.35, old));
      const pale = exp(side.mul(side).mul(-3)).mul(torn.mul(0.8).add(0.75)).add(peel);
      result.assign(
        vec3(
          smoothstep(0.12, 0.85, core).mul(edge).mul(old.mul(-0.3).add(1)),
          pale.mul(edge).mul(left.sqrt()).saturate(),
          0,
        ),
      );
    });
    return vec4(result.mul(force), 1);
  })();

/** Draws the foam ribbons (core/foamTrail.ts) from above into a map for the surface. */
export class FoamTrailMap {
  readonly target: RenderTarget;
  readonly sheet: FoamSheet;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material = new NodeMaterial();
  private readonly clear = new Color();
  private readonly window;
  private readonly map;
  constructor(fleet: FoamFleet) {
    this.target = new RenderTarget(fleet.texels, fleet.texels, foamSampling);
    this.target.texture.name = "foam-trail";
    this.sheet = new FoamSheet(fleet, this.material);
    this.window = uniform(this.sheet.window);
    this.map = texture(this.target.texture);
    const place = attribute<"vec4">("place", "vec4"),
      look = attribute<"vec4">("look", "vec4");
    const at = place.xy.sub(this.window.xy).div(this.window.z).mul(2);
    Object.assign(this.material, foamBlending);
    // Row 0 of a target is its top here, and the lowest z as in the other maps.
    this.material.vertexNode = vec4(at.x, at.y.negate(), 0, 1);
    this.material.fragmentNode = streaks(varying(place), varying(look));
  }
  /** x white foam, y pale water round it, z where the ribbons replace the soft wash. */
  read(p: Point) {
    const uv = p.sub(this.window.xy).div(this.window.z).add(0.5).toVar();
    const inside = uv.min(uv.oneMinus());
    return this.map
      .sample(uv)
      .rgb.mul(this.window.w)
      .mul(step(float(0), inside.x.min(inside.y)));
  }
  render(renderer: WebGPURenderer) {
    const { texels } = this.sheet.fleet;
    this.target.setSize(texels, texels);
    if (!this.sheet.refresh()) return;
    const target = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace(),
      mip = renderer.getActiveMipmapLevel(),
      alpha = renderer.getClearAlpha(),
      { autoClear, autoClearColor } = renderer;
    renderer.getClearColor(this.clear);
    try {
      renderer.setRenderTarget(this.target);
      renderer.setClearColor(0, 0);
      // A host can turn these off. Then the foam of all frames would pile up.
      renderer.autoClear = renderer.autoClearColor = true;
      renderer.render(this.sheet, this.camera);
    } finally {
      Object.assign(renderer, { autoClear, autoClearColor });
      renderer.setRenderTarget(target, face, mip);
      renderer.setClearColor(this.clear, alpha);
    }
  }
  dispose() {
    this.target.dispose();
    this.sheet.dispose();
    this.material.dispose();
  }
}
