import {
  bool,
  exp,
  float,
  If,
  Loop,
  mix,
  smoothstep,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { type Node, Vector4 } from "three/webgpu";
import { LAP_REACH } from "../core/lapping.js";
import { WIND_WAVE_FADE, windWaveTable } from "../core/params.js";
import {
  WALL_GAIN,
  WALL_RANGE,
  WALL_REACH,
  WALL_RIDGE,
  WALL_WAVES,
  type Wall,
  wallUniforms,
  wallWaveUniforms,
} from "../core/walls.js";
import { lapJoin, lapRound, lapState, lapWave } from "./lapping.js";

// The TSL twin of shaders/walls.glsl.ts, step by step. core/walls.ts explains the terms.

type Scalar = Node<"float">;
type Vec2 = Node<"vec2">;
type Vec4 = Node<"vec4">;
type Index = Node<"int">;

// Nested loops need names of their own, which the types of Loop do not know yet.
const each = (name: string, start: Index | number, end: Index | number, run: (i: Index) => void) =>
  Loop(
    { name, start, end, type: "int", condition: "<" } as { start: number; end: number },
    ((inputs: Record<string, Index>) => run(inputs[name] as Index)) as unknown as (inputs: {
      readonly i: Node<"int">;
    }) => void,
  );

/** The walls as uniforms and the waves they make. Build a new one when the walls change. */
export function wallNodes(walls: Iterable<Wall>, clock: Scalar) {
  const list = [...walls];
  const { spans, edges, ovals } = wallUniforms(list);
  const array = (values: Vector4[]) => uniformArray(values, "vec4" as const);
  // first side, end
  const span = array(spans.map((s) => new Vector4(s.x, s.y)));
  const oval = array(ovals);
  const edge = array(edges);
  const now = wallWaveUniforms(list, 0, 0);
  const beat = uniform(0);
  const circle = array(now.circles);
  // ring spacing, half the length of the oval, strength, range
  const lapped = array(now.laps);
  const wave = array(now.waves);
  const phases = now.phases.map(() => new Vector4());
  const phase = array(phases);
  const flank = array(now.flanks);

  function nearest(p: Vec2, o: Vec4, first: Index, end: Index) {
    const inside = bool(false).toVar();
    const best = float(1e9).toVar();
    const foot = p.toVar();
    If(first.equal(end), () => {
      const e = p.sub(o.xy);
      const l = e.length().max(1e-4).toVar();
      const d = l.sub(o.z).max(0);
      best.assign(d.mul(d));
      foot.assign(o.xy.add(e.mul(o.z).div(l)));
    });
    each("side", first, end, (i) => {
      const s = edge.element(i);
      const a = s.xy;
      const e = s.zw.sub(a);
      const c = a.add(e.mul(p.sub(a).dot(e).div(e.dot(e)).clamp(0, 1))).toVar();
      const d = p.sub(c).dot(p.sub(c)).toVar();
      If(d.lessThan(best), () => {
        best.assign(d);
        foot.assign(c);
      });
      If(a.y.greaterThan(p.y).select(1, 0).notEqual(s.w.greaterThan(p.y).select(1, 0)), () => {
        If(p.x.lessThan(a.x.add(e.x.mul(p.y.sub(a.y)).div(e.y))), () => {
          inside.assign(inside.not());
        });
      });
    });
    return vec3(foot, inside.select(0, best.sqrt())).toVar();
  }
  const pass = (e: Vec2, d: Vec2, len: Scalar, side: Scalar) => {
    const v = e.length().sub(d.dot(e)).max(0).div(len).sqrt().mul(2).mul(side).toVar();
    return v.div(v.mul(v).add(1).sqrt()).mul(-0.5).add(0.5);
  };
  /** One wave coming back: height in x, slope in yz, steepness of the ridge in w. */
  function back(
    p: Vec2,
    d: Vec2,
    k: Scalar,
    amp: Scalar,
    turned: Scalar,
    shift: Scalar,
    [first, end]: readonly [Index, Index],
    corners: Vec4,
  ) {
    const len = float(2 * Math.PI)
      .div(k)
      .toVar();
    const path = float(1e9).toVar();
    const way = float(0).toVar();
    const leave = d.toVar();
    each("side", first, end, (i) => {
      const s = edge.element(i);
      const span = s.zw.sub(s.xy);
      const side = span.length().toVar();
      const t = span.div(side).toVar();
      const e = p.sub(s.xy).toVar();
      const height = e.x.mul(t.y).sub(e.y.mul(t.x)).toVar();
      If(height.greaterThanEqual(-0.001), () => {
        const off = height.max(0);
        const dt = d.dot(t).toVar();
        const dn = dt.mul(dt).oneMinus().max(1e-4).sqrt().toVar();
        const at = e.dot(t).sub(off.mul(dt).div(dn)).toVar();
        const q = at.clamp(0, side).toVar();
        const c = e.sub(t.mul(q)).toVar();
        const mirrored = q.equal(at);
        const r = mirrored.select(off.div(dn), c.length()).toVar();
        const l = d
          .dot(s.xy.add(t.mul(q)))
          .add(r)
          .toVar();
        If(l.lessThan(path), () => {
          path.assign(l);
          way.assign(r);
          leave.assign(
            mirrored.select(t.mul(dt).add(vec2(t.y, t.x.negate()).mul(dn)), c.div(r.max(1e-4))),
          );
        });
      });
    });
    const low = corners.xy;
    const high = corners.zw;
    const lo = d.x.mul(low.y).sub(d.y.mul(low.x));
    const hi = d.x.mul(high.y).sub(d.y.mul(high.x));
    const width = hi.sub(lo).toVar();
    const size = width
      .mul(width)
      .div(width.mul(width).add(len.mul(len).mul(0.25)))
      .toVar();
    const reach = len.mul(WALL_REACH[1]).min(WALL_REACH[0]).toVar();
    const fade = way.div(reach).oneMinus().max(0).toVar();
    const gain = turned
      .mul(WALL_GAIN)
      .mul(smoothstep(0, 1, leave.dot(d).oneMinus()))
      .mul(size);
    const th = k.mul(path).add(shift).toVar();
    const ridge = exp(th.sin().sub(1).mul(WALL_RIDGE.peak)).mul(WALL_RIDGE.scale).toVar();
    const shape = ridge.sub(WALL_RIDGE.mean);
    const rise = th.cos().mul(ridge).mul(WALL_RIDGE.peak);
    const come = vec4(
      fade.mul(shape),
      leave.mul(k.mul(fade).mul(rise).sub(shape.mul(2).div(reach))),
      k.mul(fade).mul(ridge).mul(ridge),
    ).mul(gain.mul(fade));
    const at = d.dot(p);
    const across = d.x.mul(p.y).sub(d.y.mul(p.x));
    const open = pass(p.sub(low), d, len, across.greaterThan(lo).select(1, -1))
      .add(pass(p.sub(high), d, len, across.lessThan(hi).select(1, -1)))
      .min(1);
    const behind = at
      .sub(mix(d.dot(low), d.dot(high), across.sub(lo).div(width).clamp(0, 1)))
      .toVar();
    const lee = size
      .mul(amp)
      .mul(open.oneMinus())
      .mul(smoothstep(0, width.mul(0.3), behind))
      .mul(smoothstep(10, 22, behind).oneMinus());
    const flat = k.mul(at).add(shift);
    return come.sub(vec4(flat.sin(), d.mul(k.mul(flat.cos())), 0).mul(lee));
  }

  return {
    /** Waves of the moment. */
    update(t: number, windDirDeg: number, cycles: number) {
      beat.value = cycles;
      const next = wallWaveUniforms(list, t, windDirDeg);
      for (const key of ["circles", "laps", "waves", "flanks"] as const)
        next[key].forEach((v, i) => {
          now[key][i]?.copy(v);
        });
      next.phases.forEach((v, i) => {
        phases[i]?.set(v.x, v.y, 0, 0);
      });
    },
    /** spacing: the distance between samples (m). Call inside an Fn. */
    waves(xz: Vec2, depth: Scalar, windAmp: Scalar, swellAmp: Scalar, spacing: Scalar) {
      const sum = vec4(0).toVar();
      const lap = lapState();
      each("wall", 0, list.length, (w) => {
        const o = circle.element(w);
        const away = xz.distance(o.xy).sub(o.z).toVar();
        If(away.lessThan(WALL_RANGE), () => {
          const s = span.element(w);
          const sea = lapped.element(w).toVar();
          const sides = [s.x.toInt().toVar(), s.y.toInt().toVar()] as const;
          const p = xz.toVar();
          const round = lapRound(xz, oval.element(w), sea.y).toVar();
          If(away.min(round.x).lessThan(sea.x.mul(LAP_REACH)), () => {
            const near = nearest(xz, o, ...sides);
            If(near.z.equal(0), () => {
              p.assign(near.xy);
            });
            lapJoin(lap, xz, near, round, sea);
          });
          const rim = smoothstep(0.6 * WALL_RANGE, WALL_RANGE, away)
            .oneMinus()
            .toVar();
          // A circle has no sides and sends no waves back.
          const count = sides[0].equal(sides[1]).select(0, WALL_WAVES).toInt().toVar();
          each("wave", 0, count, (i) => {
            const a = wave.element(i);
            const b = phase.element(i);
            const len = float(2 * Math.PI).div(a.z);
            const amp = i
              .lessThan(windWaveTable.length)
              .select(windAmp, swellAmp)
              .mul(rim)
              .mul(
                smoothstep(
                  len.mul(WIND_WAVE_FADE[0]),
                  len.mul(WIND_WAVE_FADE[1]),
                  spacing,
                ).oneMinus(),
              )
              .toVar();
            If(amp.greaterThan(1e-5), () => {
              const corners = flank.element(w.mul(WALL_WAVES).add(i)).toVar();
              const strength = amp.mul(b.y).mul(o.w);
              sum.addAssign(back(p, a.xy, a.z, amp.mul(a.w), strength, b.x, sides, corners));
            });
          });
        });
      });
      lap.share.mulAssign(smoothstep(0.02, 0.2, depth));
      return { back: sum, lap, lapping: lapWave(xz, lap, spacing, clock, beat) };
    },
  };
}
export type WallNodes = ReturnType<typeof wallNodes>;
