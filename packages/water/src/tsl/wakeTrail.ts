import {
  float,
  If,
  int,
  Loop,
  mix,
  smoothstep,
  step,
  uniform,
  uniformArray,
  vec2,
  vec4,
} from "three/tsl";
import type { Node, UniformArrayNode } from "three/webgpu";
import type { WakeState } from "../core/wakeState.js";

type Vectors = UniformArrayNode<"vec4">;
type Scalar = Node<"float">;
type Point = Node<"vec2">;

/** three's types leave out element() on vectors. */
const component = (v: Node<"vec4">, i: Node<"int">) =>
  (v as unknown as { element(i: Node<"int">): Scalar }).element(i).toVar();

/** The wake of the trail owner, laid along the path it sailed. TSL twin of trailWake() in
 * webgl2/wakeField.ts. */
export function trailNodes(u: WakeState["inputs"], src: Vectors, dirs: Vectors) {
  const path = uniformArray(u.uTrail.value, "vec4" as const),
    axes = uniformArray(u.uTrailAxis.value, "vec4" as const),
    planes = uniformArray(u.uPlanes.value, "vec4" as const);
  const bounds = uniform(u.uBounds.value),
    hull = uniform(u.uTrailHull.value);
  const samples = uniform(0, "int"),
    slot = int(hull.w);

  // d: offset from the path, with the age, speed and sample index of the water there.
  function wave(p: Point, d: Point, age: Scalar, speed: Scalar, index: Scalar, end: Scalar) {
    const radius = d.length().toVar(),
      normal = d.div(radius.max(0.001));
    const v = speed.clamp(0.4, 12).toVar(),
      sp = smoothstep(0.25, 3, speed);
    const stern = age.sub(hull.x.div(v)).toVar(),
      bow = age.add(hull.x.div(v)).toVar();
    const ahead = p.sub(src.element(slot).xy).dot(dirs.element(slot).xy).sub(hull.x);
    const mask = mix(
      1,
      smoothstep(-1, 0.6, ahead).oneMinus(),
      smoothstep(1, 2.5, index).oneMinus(),
    );
    const tail = smoothstep(end.sub(3), end.sub(1.2), index).oneMinus();
    const gain = mask.mul(tail).mul(hull.z).mul(sp).toVar();
    const width = hull.y.mul(0.8).add(stern.max(0).mul(0.22)).toVar();
    const edge = radius.sub(width);
    const wash = radius
      .mul(radius)
      .negate()
      .div(width.mul(width).mul(0.55))
      .exp()
      .add(edge.mul(edge).mul(-5).exp().mul(0.45))
      .mul(smoothstep(0, 0.3, stern))
      .mul(stern.max(0).negate().div(float(12).div(v).min(2.6)).exp())
      .toVar();
    const x = radius.sub(hull.y.mul(0.9).add(v.mul(0.33).mul(bow))).toVar();
    const sig = bow.mul(0.1).add(0.55),
      xx = x.mul(x).negate();
    const arms = xx
      .div(sig.mul(sig))
      .exp()
      .mul(bow.negate().div(float(18).div(v).min(3)).exp())
      .mul(smoothstep(0, 0.5, bow));
    const churn = radius.mul(4).sub(age.mul(3)).sin().mul(wash).mul(0.05);
    // Keep broad bow arms in the normal only.
    const bubbles = smoothstep(0.12, 0.9, stern)
      .oneMinus()
      .mul(smoothstep(0.04, 0.45, src.element(slot).w));
    return {
      slope: normal.mul(churn.sub(x.mul(3.6).sin().mul(arms).mul(0.3))).mul(gain),
      foam: wash.mul(0.52).mul(bubbles).mul(gain),
    };
  }

  // Every stretch of path that p lies beside adds one wave. Both neighbours of a point test the
  // same plane through it, so each hands over to the next at one foot, age and distance.
  function stretch(p: Point, i: Node<"int">, fa: Scalar, fb: Scalar, slope: Point, foam: Scalar) {
    const next = i.add(1);
    const a = axes.element(i).toVar(),
      b = axes.element(next).toVar();
    const la = a.xy.length().toVar(),
      lb = b.xy.length().toVar();
    const h = fa
      .lessThan(0)
      .select(0, fa.div(fa.sub(fb.mul(la).div(lb))))
      .toVar();
    const at = mix(path.element(i), path.element(next), h).toVar();
    const d = p.sub(at.xy).toVar(),
      t = mix(a.xy.div(la), b.xy.div(lb), h).toVar();
    // Fade out before the centre of the turn, where the planes cross and a stretch ends.
    const side = t.x.mul(d.y).sub(t.y.mul(d.x)).div(t.length().max(0.001));
    const turn = mix(a.zw, b.zw, h);
    const fade = smoothstep(vec2(0.35), vec2(0.85), turn.mul(side)).oneMinus().toVar();
    const weight = fade.x.mul(fade.y).toVar();
    If(weight.greaterThan(0), () => {
      const end = axes.element(samples.sub(1)).xy.length();
      const one = wave(p, d, at.z, at.w, mix(la, lb, h).sub(1), end);
      slope.addAssign(one.slope.mul(weight));
      foam.addAssign(one.foam.mul(weight));
    });
  }

  function shade(p: Point, slope: Point, foam: Scalar) {
    const inside = p.greaterThanEqual(bounds.xy).all().and(p.lessThanEqual(bounds.zw).all());
    If(samples.greaterThanEqual(2).and(inside), () => {
      const last = float(-1).toVar();
      // Four planes at a time: this search is most of the cost.
      Loop(samples.add(3).div(4), ({ i: k }) => {
        const row = (n: number) => planes.element(k.mul(3).add(n));
        const fb = row(0).mul(p.x).add(row(1).mul(p.y)).add(row(2)).toVar();
        const fa = vec4(last, fb.xyz).toVar();
        last.assign(fb.w);
        const hit = step(0, fa).mul(step(0, fb).oneMinus()).toVar();
        // round cap ahead of the hull
        If(k.equal(0).and(fb.x.lessThan(0)), () => {
          hit.y.assign(1);
        });
        If(hit.dot(vec4(1)).greaterThan(0), () => {
          // Both loops call their counter i in the shader, so keep the outer one here.
          const first = k.mul(4).sub(1).toVar();
          Loop(4, ({ i: lane }) => {
            If(component(hit, lane).greaterThan(0), () => {
              const i = first.add(lane).toVar();
              stretch(p, i, component(fa, lane), component(fb, lane), slope, foam);
            });
          });
        });
      });
    });
  }

  return {
    samples,
    /** The slot whose source owns the trail. */
    slot,
    shade,
  };
}
