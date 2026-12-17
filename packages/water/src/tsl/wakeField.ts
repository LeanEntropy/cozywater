import {
  Continue,
  Fn,
  float,
  If,
  int,
  Loop,
  mix,
  smoothstep,
  texture,
  uniform,
  uniformArray,
  uv,
  vec2,
  vec4,
} from "three/tsl";
import {
  HalfFloatType,
  NodeMaterial,
  QuadMesh,
  RenderTarget,
  type Texture,
  type WebGPURenderer,
} from "three/webgpu";
import { WakeState } from "../core/wakeState.js";

// One fragment per field texel. RG perturbs the reflection, B gates foam and glow.
function fieldNodes(state: WakeState) {
  const u = state.inputs;
  const src = uniformArray(u.uSrc.value, "vec4" as const);
  const dirs = uniformArray(u.uSrcDir.value, "vec4" as const);
  const packets = uniformArray(u.packets.value, "vec4" as const);
  const shapes = uniformArray(u.shape.value, "vec3" as const);
  const path = uniformArray(u.uTrail.value, "vec4" as const);
  const rect = uniform(state.rect),
    pose = uniform(state.pose),
    splash = uniform(state.splash);
  const bounds = uniform(u.uBounds.value),
    hull = uniform(u.uTrailHull.value);
  const time = uniform(0),
    count = uniform(0, "int"),
    samples = uniform(0, "int");
  const footprint = texture(u.footprint.value);

  const fragment = Fn(() => {
    const p = rect.xy.add(uv().sub(0.5).mul(rect.z));
    const collar = float(0).toVar();
    const slope = vec2(0).toVar(),
      foam = float(0).toVar();
    If(splash.z.greaterThan(0), () => {
      const d = p.sub(splash.xy);
      const r = d.length().sub(0.22).sub(splash.z.oneMinus().mul(1.55));
      const crest = r.mul(r).mul(-32).exp().mul(splash.z);
      slope.assign(d.add(0.0001).normalize().mul(crest).mul(0.28));
      foam.assign(crest.mul(1.4));
    });
    Loop(count, ({ i }) => {
      const s = src.element(i),
        sd = dirs.element(i),
        shape = shapes.element(i).x,
        axis = shapes.element(i).yz;
      If(s.z.lessThanEqual(0), () => {
        Continue();
      });
      const d = p.sub(s.xy),
        normal = d.add(0.0001).normalize();
      const dir = sd.xy,
        perp = vec2(dir.y.negate(), dir.x);
      const along = d.dot(dir),
        lat = d.dot(perp);
      const box = vec2(d.dot(axis), d.dot(vec2(axis.y.negate(), axis.x)))
        .abs()
        .sub(sd.zw);
      const circle = shape.lessThan(-0.5),
        legs = circle.and(sd.w.lessThan(0.25));
      const raft = shape.greaterThan(0.5);
      const r = circle
        .select(d.length().sub(sd.w), box.max(0).length().add(box.x.max(box.y).min(0)))
        .toVar();
      If(legs.and(r.greaterThan(4)), () => {
        Continue();
      });
      If(raft, () => {
        const local = vec2(d.dot(vec2(pose.x, pose.y.negate())), d.dot(pose.yx));
        r.assign(footprint.sample(local.div(pose.w).add(0.5)).level(float(0)).r.mul(10).sub(1));
        If(r.greaterThan(8.9), () => {
          Continue();
        });
      });
      const speed = s.w.toVar();
      const env = r.max(0).mul(-0.6).exp().mul(r.greaterThanEqual(0).select(1, 0));
      const ring = r.mul(3.4).sub(time.mul(2.2)).sin().mul(env).toVar();
      If(shape.equal(0), () => {
        ring.assign(0);
        for (let j = 0; j < 2; j++) {
          const wave = packets.element(i.mul(2).add(j));
          If(wave.w.greaterThan(0), () => {
            const delta = p.sub(wave.xy),
              age = wave.z;
            const offset = delta.length().sub(sd.z.min(sd.w)).sub(age.mul(1.55));
            const u = offset.div(age.mul(0.16).add(0.34));
            const amp = wave.w
              .mul(0.19)
              .mul(smoothstep(0, 0.13, age))
              .mul(smoothstep(0.15, wave.w.mul(0.75).add(0.85), age).oneMinus());
            slope.addAssign(
              delta
                .add(0.0001)
                .normalize()
                .mul(u.mul(3).sin())
                .mul(u.mul(u).negate().exp())
                .mul(amp)
                .mul(s.z),
            );
          });
        }
      });
      If(legs, () => {
        ring.assign(r.mul(8).sub(time.mul(5)).sin().mul(env).mul(r.max(0).negate().exp()).mul(2.5));
        foam.addAssign(ring.max(0).mul(s.z).mul(0.52));
      });
      slope.addAssign(
        normal
          .mul(ring)
          .mul(smoothstep(0.4, 2.5, s.w).oneMinus().mul(0.035).add(0.02))
          .mul(s.z),
      );
      const bow = along.div(sd.z.max(0.5)).clamp(-1, 1).mul(0.5).add(0.5).toVar();
      If(raft, () => {
        const sweep = vec2(d.y, d.x.negate()).mul(pose.z);
        const relative = dir.mul(s.w).add(sweep);
        bow.assign(smoothstep(-0.25, 1.8, relative.dot(normal)));
        slope.addAssign(normal.mul(ring).mul(0.09).mul(sweep.length().min(1)));
        speed.assign(relative.length());
        const exposed = mix(
          smoothstep(-0.15, 0.6, normal.dot(vec2(0.6, 0.8))),
          bow,
          smoothstep(0.1, 0.7, speed),
        );
        foam.addAssign(
          exposed
            .mul(smoothstep(0.04, 0.3, r.abs()).oneMinus())
            .mul(time.mul(1.96).sin().mul(0.09).add(0.56))
            .mul(s.z),
        );
      });
      const bubbles = smoothstep(0.015, 0.19, r.abs())
        .oneMinus()
        .mul(smoothstep(0.3, 3, speed).mul(0.23).mul(bow).add(0.46))
        .mul(s.z);
      foam.addAssign(bubbles);
      If(shape.equal(0), () => {
        collar.addAssign(bubbles);
      });

      // Bodies without a path (including rocks in a current) shed a short V.
      const owner = samples.greaterThanEqual(2).and(i.equal(int(hull.w)));
      const behind = along.negate().sub(sd.z);
      If(
        raft.not().and(owner.not()).and(speed.greaterThan(0.05)).and(behind.greaterThan(0)),
        () => {
          const fade = smoothstep(0, 1.5, behind);
          const len = legs.select(1.1, speed.min(2).mul(5).add(3));
          const arm = lat.abs().sub(sd.w.mul(0.6)).sub(behind.mul(0.34));
          const weight = arm
            .mul(arm)
            .negate()
            .div(behind.mul(0.05).add(0.2))
            .exp()
            .mul(behind.negate().div(len).exp());
          slope.addAssign(
            perp
              .mul(lat.sign())
              .mul(weight)
              .mul(fade)
              .mul(behind.mul(2.6).sub(time.mul(4)).sin())
              .mul(0.07)
              .mul(speed.min(2))
              .mul(smoothstep(0.15, 0.75, speed))
              .mul(s.z),
          );
          const streak = lat
            .mul(lat)
            .negate()
            .div(sd.w.mul(sd.w).mul(0.35).add(behind.mul(0.25)))
            .exp()
            .mul(behind.negate().div(len.mul(0.7)).exp())
            .mul(fade);
          foam.addAssign(
            smoothstep(0.2, 1.5, behind)
              .oneMinus()
              .mul(streak)
              .mul(0.46)
              .mul(speed.min(1.5))
              .mul(s.z),
          );
        },
      );
    });

    // Project onto the nearest segment of the advected history. Interpolate age
    // and speed there so the wash follows turns even after the hull stops.
    If(
      samples
        .greaterThanEqual(2)
        .and(p.greaterThanEqual(bounds.xy).all())
        .and(p.lessThanEqual(bounds.zw).all()),
      () => {
        const best = float(1e9).toVar(),
          delta = vec2(0).toVar();
        const age = float(0).toVar(),
          speed = float(0).toVar(),
          index = float(0).toVar();
        Loop(samples.sub(1), ({ i }) => {
          const a = path.element(i),
            b = path.element(i.add(1));
          const ab = b.xy.sub(a.xy);
          const h = p.sub(a.xy).dot(ab).div(ab.dot(ab).max(0.0001)).saturate();
          const d = p.sub(a.xy.add(ab.mul(h))),
            dd = d.dot(d);
          If(dd.lessThan(best), () => {
            best.assign(dd);
            delta.assign(d);
            age.assign(mix(a.z, b.z, h));
            speed.assign(mix(a.w, b.w, h));
            index.assign(float(i).add(h));
          });
        });
        const radius = best.sqrt(),
          normal = delta.div(radius.max(0.001));
        const v = speed.clamp(0.4, 12),
          sp = smoothstep(0.25, 3, speed);
        const stern = age.sub(hull.x.div(v)),
          bow = age.add(hull.x.div(v));
        const slot = int(hull.w);
        const ahead = p.sub(src.element(slot).xy).dot(dirs.element(slot).xy).sub(hull.x);
        const mask = mix(
          1,
          smoothstep(-1, 0.6, ahead).oneMinus(),
          smoothstep(1, 2.5, index).oneMinus(),
        );
        const tail = smoothstep(float(samples).sub(3), float(samples).sub(1.2), index).oneMinus();
        const gain = mask.mul(tail).mul(hull.z).mul(sp);
        const width = hull.y.mul(0.8).add(stern.max(0).mul(0.22));
        const edge = radius.sub(width);
        const wash = best
          .negate()
          .div(width.mul(width).mul(0.55))
          .exp()
          .add(edge.mul(edge).mul(-5).exp().mul(0.45))
          .mul(smoothstep(0, 0.3, stern))
          .mul(stern.max(0).negate().div(float(12).div(v).min(2.6)).exp());
        const x = radius.sub(hull.y.mul(0.9).add(v.mul(0.33).mul(bow)));
        const sig = bow.mul(0.1).add(0.55),
          xx = x.mul(x).negate();
        const arms = xx
          .div(sig.mul(sig))
          .exp()
          .mul(bow.negate().div(float(18).div(v).min(3)).exp())
          .mul(smoothstep(0, 0.5, bow));
        const churn = radius.mul(4).sub(age.mul(3)).sin().mul(wash).mul(0.05);
        slope.addAssign(normal.mul(churn.sub(x.mul(3.6).sin().mul(arms).mul(0.3))).mul(gain));
        // Keep broad bow arms in the normal only.
        const bubbles = smoothstep(0.12, 0.9, stern)
          .oneMinus()
          .mul(smoothstep(0.04, 0.45, src.element(slot).w));
        foam.addAssign(wash.mul(0.52).mul(bubbles).mul(gain));
      },
    );
    const edge = uv().min(uv().oneMinus());
    return vec4(slope, foam, collar).mul(smoothstep(0, 0.1, edge.x.min(edge.y)));
  })();
  return {
    fragment,
    update(t: number) {
      time.value = t;
      count.value = u.uCount.value;
      samples.value = u.uTrailN.value;
      footprint.value = u.footprint.value;
    },
  };
}

export class WakeField extends WakeState {
  readonly target: RenderTarget;
  private readonly nodes;
  private readonly material = new NodeMaterial();
  private readonly quad = new QuadMesh(this.material);
  constructor(fallback: Texture, resolution: number, span?: number, limit?: number) {
    super(fallback, span, limit);
    this.target = new RenderTarget(resolution, resolution, {
      type: HalfFloatType,
      depthBuffer: false,
    });
    this.target.texture.name = "wake-field";
    this.nodes = fieldNodes(this);
    this.material.depthTest = this.material.depthWrite = false;
    this.material.fragmentNode = this.nodes.fragment;
  }
  render(renderer: WebGPURenderer, x: number, z: number, time: number) {
    const texel = this.rect.z / this.target.width;
    this.rect.set(Math.round(x / texel) * texel, Math.round(z / texel) * texel, this.rect.z, 1);
    this.nodes.update(time);
    const prev = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace(),
      mip = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(this.target);
      this.quad.render(renderer);
    } finally {
      renderer.setRenderTarget(prev, face, mip);
    }
  }
  override dispose() {
    super.dispose();
    this.target.dispose();
    this.material.dispose();
  }
}
