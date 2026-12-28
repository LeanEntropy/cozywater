import { exp, float, If, mix, smoothstep, vec2, vec3 } from "three/tsl";
import type { Node, TextureNode } from "three/webgpu";
import {
  LAP_BAY,
  LAP_BENDS,
  LAP_CLOCK,
  LAP_FORCE,
  LAP_HEIGHT,
  LAP_JOIN,
  LAP_PEAK,
  LAP_RIDGE,
  LAP_ROUND,
  LAP_STRETCH,
  LAP_SWING,
} from "../core/lapping.js";

// The TSL twin of shaders/lapping.glsl.ts, step by step. core/lapping.ts explains the terms.

type Scalar = Node<"float">;
type Vec2 = Node<"vec2">;
type Vec3 = Node<"vec3">;
const TURN = 2 * Math.PI;

/** What the walls near by add up to at a point. Call inside an Fn. */
export const lapState = () => ({
  d: float(1e9).toVar(),
  spacing: float(1).toVar(),
  share: float(0).toVar(),
  range: float(1).toVar(),
  ring: float(0).toVar(),
  beat: float(0).toVar(),
  come: float(0).toVar(),
  force: float(0).toVar(),
  grad: vec2(0).toVar(),
});
export type Lap = ReturnType<typeof lapState>;

export function lapRound(p: Vec2, oval: Node<"vec4">, half: Scalar) {
  const a = p.sub(oval.xy).sub(oval.zw);
  const b = p.sub(oval.xy).add(oval.zw);
  const la = a.length();
  const lb = b.length();
  const slope = a.div(la.max(1e-4)).add(b.div(lb.max(1e-4)));
  return vec3(la.add(lb).mul(0.5).sub(half), slope.mul(0.5));
}

export function lapJoin(lap: Lap, p: Vec2, near: Vec3, round: Vec3, sea: Node<"vec4">) {
  const spacing = sea.x;
  const off = near.z
    .greaterThan(0)
    .select(p.sub(near.xy).div(near.z.max(1e-9)), vec2(0))
    .toVar();
  const oval = round.x
    .lessThan(near.z.mul(LAP_BAY))
    .select(vec3(near.z, off).mul(LAP_BAY), round)
    .toVar();
  const wide = spacing.mul(LAP_ROUND);
  const h = near.z.div(wide).min(1).toVar();
  const m = h.mul(h).mul(h.mul(-2).add(3)).toVar();
  const q = mix(near.z, oval.x, m).div(spacing).toVar();
  const turn = h.mul(h.oneMinus()).mul(6).div(wide).mul(oval.x.sub(near.z));
  const grad = off.mul(m.oneMinus().add(turn)).add(oval.yz.mul(m));
  const stretch = q.max(0).mul(LAP_STRETCH).add(1).reciprocal().toVar();
  const s = q.mul(stretch).toVar();
  const mine = lap.d
    .greaterThan(1e8)
    .select(
      1,
      lap.d
        .min(1e8)
        .sub(s)
        .mul(0.5 / LAP_JOIN)
        .add(0.5)
        .clamp(0, 1),
    )
    .toVar();
  lap.d.assign(
    mine
      .greaterThanEqual(1)
      .select(s, mix(lap.d, s, mine).sub(mine.mul(mine.oneMinus()).mul(LAP_JOIN))),
  );
  lap.grad.assign(mix(lap.grad, grad.mul(stretch).mul(stretch).div(spacing), mine));
  lap.spacing.assign(mix(lap.spacing, spacing, mine));
  lap.share.assign(mix(lap.share, sea.z, mine));
  lap.range.assign(mix(lap.range, sea.w, mine));
}

function lapClock(u: Scalar) {
  let value = u;
  let rate: Scalar = float(1);
  for (const [size, every] of LAP_CLOCK) {
    const a = u.mul(TURN / every);
    value = value.add(a.sin().mul(size));
    rate = rate.add(a.cos().mul((size * TURN) / every));
  }
  return { value: value.toVar(), rate: rate.toVar() };
}
const lapRidge = (u: Scalar) =>
  exp(u.mul(TURN).cos().sub(1).mul(LAP_PEAK)).mul(LAP_RIDGE.scale).toVar();
const reached = (lap: Lap) => lap.d.lessThan(lap.range).and(lap.share.greaterThan(0));

/** Height in x, slope in yz. grid: the distance between samples (m). */
export function lapWave(p: Vec2, lap: Lap, grid: Scalar, clock: Scalar, cycles: Scalar) {
  const wave = vec3(0).toVar();
  If(reached(lap), () => {
    const s = lap.d;
    let beat: Scalar = cycles.negate();
    let bend: Vec2 = vec2(0);
    for (const [x, z, drift, start, size] of LAP_BENDS) {
      const a = p.dot(vec2(x, z)).add(clock.mul(drift)).add(start);
      beat = beat.add(a.sin().mul(size));
      bend = bend.add(vec2(x, z).mul(a.cos().mul(size)));
    }
    beat = beat.toVar();
    bend = bend.toVar();
    const gone = lapClock(s.add(beat));
    const come = lapClock(beat.sub(s.div(LAP_SWING[1])));
    lap.ring.assign(gone.value);
    lap.beat.assign(lapClock(beat).value);
    lap.come.assign(come.value);
    const [mean, change, fx, fz, ring, phase] = LAP_FORCE;
    const th = p.dot(vec2(fx, fz)).add(s.add(beat).mul(ring)).add(phase).toVar();
    lap.force.assign(th.sin().mul(change).add(mean));
    const fade = s.div(lap.range).oneMinus().toVar();
    const cell = grid.mul(lap.grad.length()).toVar();
    const fine = fade
      .mul(fade)
      .mul(smoothstep(0.3, 0.55, cell).oneMinus())
      .toVar();
    const out = lap.force.mul(fine).toVar();
    const decay = exp(s.mul(-LAP_SWING[0]))
      .mul(LAP_HEIGHT[1])
      .mul(smoothstep(0.8, 1.4, cell).oneMinus())
      .toVar();
    const left = lap.range.sub(s).toVar();
    const swing = decay.mul(left.min(1)).toVar();
    const a = lapRidge(gone.value);
    const b = lapRidge(come.value);
    const { mean: rest } = LAP_RIDGE;
    const along = lap.grad.add(bend);
    const stronger = vec2(fx, fz)
      .add(along.mul(ring))
      .mul(th.cos().mul(change).mul(fine))
      .sub(lap.grad.mul(out.div(fade).mul(2).div(lap.range)));
    const leaving = along.mul(
      out
        .mul(a)
        .mul(gone.value.mul(TURN).sin())
        .mul(gone.rate)
        .mul(TURN * LAP_PEAK),
    );
    const arriving = lap.grad.mul(b.sub(rest).mul(LAP_SWING[0])).add(
      bend.sub(lap.grad.div(LAP_SWING[1])).mul(
        b
          .mul(come.value.mul(TURN).sin())
          .mul(come.rate)
          .mul(TURN * LAP_PEAK),
      ),
    );
    wave.assign(
      vec3(
        out.mul(a.sub(rest)).add(swing.mul(b.sub(rest))),
        stronger
          .mul(a.sub(rest))
          .sub(leaving)
          .sub(arriving.mul(swing))
          .sub(lap.grad.mul(b.sub(rest)).mul(left.lessThan(1).select(decay, 0))),
      )
        .mul(lap.spacing)
        .mul(lap.share)
        .mul(LAP_HEIGHT[0]),
    );
  });
  return wave;
}

/** Slope of the fine ripples that ride on the rings. */
export function lapFine(p: Vec2, lap: Lap, footprint: Scalar, ripple: TextureNode<"vec4">) {
  const u = lap.ring;
  const fade = lap.d.div(lap.range).oneMinus();
  const front = u.sub(0.18).mul(TURN).cos().mul(0.325).add(0.675);
  const detail = smoothstep(0.05, 0.12, footprint.div(lap.spacing)).oneMinus();
  const broad = ripple.sample(p.div(5)).b;
  const wave = u
    .mul(TURN * 4)
    .add(broad.mul(5))
    .sin()
    .mul(0.16)
    .add(
      u
        .mul(TURN * 7)
        .sub(broad.mul(7))
        .sin()
        .mul(0.08),
    );
  const slope = lap.grad
    .div(lap.grad.length().max(1e-4))
    .mul(lap.share.mul(fade).mul(front).mul(detail).mul(wave));
  return reached(lap).select(slope, vec2(0));
}

/** Ring lines in x, white foam in y, shade of the water near the wall in z. */
export function lapFoam(
  p: Vec2,
  lap: Lap,
  footprint: Scalar,
  t: Scalar,
  ripple: TextureNode<"vec4">,
  bubbles: TextureNode<"vec4">,
) {
  const s = lap.d;
  const soft = footprint.div(lap.spacing);
  const amount = lap.share.mul(2);
  const strong = amount.min(1);
  const white = smoothstep(0.35, 1, amount);
  const fade = s.div(lap.range).oneMinus().max(0).toVar();
  const broad = ripple.sample(p.div(7).add(vec2(0.013, -0.009).mul(t))).ba.toVar();
  const fine = bubbles.sample(p.div(1.6).add(vec2(0.011, 0.007).mul(t))).g;
  const lace = bubbles.sample(p.div(3.4).add(broad.mul(0.08)).sub(vec2(0.006, 0.01).mul(t))).g;
  const patch = ripple.sample(p.div(13).sub(vec2(0.004, 0.007).mul(t))).ab;
  const clump = mix(fine, lace, patch.x.mul(0.6).add(0.25)).add(patch.y.sub(0.5).mul(0.35)).toVar();

  const off = lap.ring.add(0.5).fract().sub(0.5).toVar();
  const width = mix(0.035, 0.12, fade.mul(fade)).mul(broad.y.mul(1.2).add(0.4)).max(soft.mul(0.7));
  const line = exp(off.div(width).pow2().negate()).toVar();
  const left = broad.x.mul(0.64).add(clump.mul(0.36)).add(0.06).add(lap.force.sub(0.74).mul(0.45));
  const gaps = smoothstep(fade.mul(-0.6).add(0.52), fade.mul(-0.45).add(0.72), left);
  const near = lap.come.add(0.5).fract().sub(0.5);
  const rings = line
    .mul(gaps)
    .mul(fade.mul(0.75).add(0.25))
    .mul(smoothstep(0, 0.25, fade))
    .max(
      broad.x
        .mul(0.16)
        .add(0.14)
        .mul(exp(near.mul(near).mul(-130)))
        .mul(smoothstep(0.22, 0.83, fade)),
    );

  const rise = lap.beat.mul(TURN).cos().mul(0.5).add(0.5);
  const wide = rise.mul(0.16).mul(broad.x.add(0.4)).add(0.05);
  const edge = smoothstep(
    wide.mul(0.35),
    wide.add(0.06).add(soft),
    s.add(clump.oneMinus().sub(0.5).mul(0.16)),
  ).oneMinus();
  const collar = edge.mul(mix(0.55, 1, smoothstep(0.3, 0.6, clump)));
  const young = smoothstep(0.35, 0.95, fade);
  const trail = off.lessThan(0).select(exp(off.mul(4.5)), exp(off.mul(off).mul(-120)));
  const cover = young
    .mul(lap.force)
    .mul(line.max(trail.mul(0.6)))
    .toVar();
  const crest = smoothstep(cover.mul(-0.62).add(0.78), cover.mul(-0.62).add(1.08), clump.add(0.12))
    .mul(white.mul(0.85))
    .mul(smoothstep(0.03, 0.25, cover));
  const all = vec3(
    rings.mul(amount).mul(white).min(1),
    collar.max(crest).mul(strong).min(1),
    strong.mul(exp(s.mul(-0.6))).mul(smoothstep(0, 0.25, fade)),
  );
  return reached(lap).select(all, vec3(0));
}
