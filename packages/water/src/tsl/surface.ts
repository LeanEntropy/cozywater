import {
  cameraPosition,
  exp,
  Fn,
  float,
  If,
  mix,
  modelWorldMatrix,
  positionGeometry,
  positionWorld,
  pow,
  reflect,
  smoothstep,
  texture,
  uniform,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  Color,
  DoubleSide,
  MathUtils,
  MeshBasicNodeMaterial,
  type Node,
  Vector2,
  Vector4,
} from "three/webgpu";
import { deriveCalm, swellUniforms } from "../core/params.js";
import { calmAt } from "../core/presets.js";
import { mappedFlow, type Simulation } from "../core/simulation.js";
import { MAP_DEPTH_RANGE } from "../core/waterMap.js";
import { bedTexture, DEFAULT_BED } from "../webgl2/bed.js";
import { makeRippleTexture } from "../webgl2/textures.js";
import type { WaterEnv } from "../webgl2/waterMaterial.js";
import type { InteractiveField } from "./interactive.js";
import type { PlanarMirror } from "./reflection.js";
import { shoreline } from "./shore.js";
import { terrainFilm } from "./swash.js";
import { opaqueHit, visibilityAt } from "./transmission.js";
import type { WakeField } from "./wakeField.js";

export function surface(
  sim: Simulation,
  contacts: Parameters<typeof shoreline>[1],
  reflectionPass: PlanarMirror,
  field: WakeField,
) {
  const wakeRect = uniform(field.rect),
    wakeMap = texture(field.target.texture),
    glow = uniform(new Color()),
    wakeFoam = uniform(0);
  const planar = uniform(0),
    projection = uniform(reflectionPass.textureMatrix),
    reflectionMap = texture(reflectionPass.target.texture),
    blur = uniform(0),
    distort = uniform(0);
  const bands = shoreline(sim, contacts);
  const material = new MeshBasicNodeMaterial();
  material.side = DoubleSide;
  material.fog = false;
  const { bounds: b, host } = sim;
  const map = texture(),
    shore = texture(),
    shelfDepth = uniform(1),
    reach = uniform(1),
    sheet = uniform(new Color()),
    scatter = uniform(0),
    paws = uniform(0),
    chop = uniform(0),
    mirror = uniform(0),
    ripple = texture(makeRippleTexture()),
    bed = texture(bedTexture());
  const rect = new Vector4(b.x0, b.z0, 1 / b.sizeX, 1 / b.sizeZ);
  const level = host.level ?? 0;
  const clock = uniform(0),
    swell = uniform(0),
    fade = uniform(1);
  const sheetTint = new Color(0.55, 1.28, 1.08);
  const white = new Color(),
    shoreLight = uniform(new Color());
  const shallow = uniform(new Color()),
    deep = uniform(new Color()),
    bodyLight = uniform(new Color());
  const sky = uniform(new Color()),
    horizon = uniform(new Color()),
    fog = uniform(new Color()),
    density = uniform(0);
  const sun = uniform(new Color()),
    light = uniform(new Vector4());
  const caustics = uniform(0),
    absorb = uniform(0),
    reflection = uniform(0),
    glitter = uniform(0),
    shine = uniform(0);
  const wind = uniform(new Vector2()),
    flow = uniform(new Vector2()),
    speed = uniform(0);
  const scale = uniform(1),
    rain = uniform(0),
    amount = uniform(0),
    shelter = uniform(0),
    breath = uniform(0);
  const waves = swellUniforms();
  const initial = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xz;
  const sample = (p: typeof initial) => {
    const uv = p.sub(vec2(rect.x, rect.y)).mul(vec2(rect.z, rect.w));
    const outside = uv.sub(0.5).abs().max(0.0);
    return outside.x
      .max(outside.y)
      .greaterThan(0.5)
      .select(vec4(1, 128 / 255, 128 / 255, 1), map.sample(uv).level(float(0)));
  };
  const original = varying(initial);
  // Reuse the displacement phase on Low. Keep one pipeline for live tier switches.
  const vertexNormal = varyingProperty("vec3", "cozySwellNormal");
  const full = uniform(1);
  let patch: InteractiveField | undefined;
  const position = Fn(() => {
    const depth = sample(initial).r.mul(MAP_DEPTH_RANGE);
    const amp = swell.mul(smoothstep(fade.mul(0.1875), fade, depth));
    const p = vec3(positionGeometry.x, level, positionGeometry.z).toVar();
    const normal = vec3(0, 1, 0).toVar();
    const dist = initial.sub(cameraPosition.xz).length();
    waves.a.forEach((a, i) => {
      const w = waves.b[i];
      if (!w) return;
      const dir = vec2(a.x, a.y),
        L = 6.2831853 / a.z;
      const A = amp.mul(a.w).mul(smoothstep(L * 25, L * 50, dist).oneMinus());
      const th = initial.dot(dir).mul(a.z).sub(clock.mul(w.x)).add(w.y);
      const lateral = dir.mul(A.mul(w.z).mul(th.cos()));
      p.addAssign(vec3(lateral.x, A.mul(th.sin()), lateral.y));
      const slope = dir.mul(A.mul(a.z).mul(th.cos()));
      normal.subAssign(vec3(slope.x, A.mul(a.z * w.z).mul(th.sin()), slope.y));
    });
    if (patch) p.y.addAssign(patch.sample(modelWorldMatrix.mul(vec4(p, 1)).xz).x);
    vertexNormal.assign(normal);
    return p;
  });
  const fragment = Fn(() => {
    const p = positionWorld.xz;
    const mapped = sample(p);
    const depth = mapped.r.mul(MAP_DEPTH_RANGE);
    depth.lessThan(0.001).discard();
    const eye = cameraPosition.sub(positionWorld);
    const V = eye.normalize(),
      L = light.xyz.normalize();
    const n0 = vec3(0, 1, 0).toVar();
    const amp = swell.mul(smoothstep(fade.mul(0.1875), fade, depth)).mul(1.5);
    const fp = p.fwidth();
    If(full.greaterThan(0), () => {
      waves.a.forEach((a, i) => {
        const w = waves.b[i];
        if (!w) return;
        const dir = vec2(a.x, a.y),
          len = 6.2831853 / a.z;
        const A = amp
          .mul(a.w * a.z)
          .mul(smoothstep(len * 0.18, len * 0.45, fp.x.max(fp.y)).oneMinus());
        const th = original.dot(dir).mul(a.z).sub(clock.mul(w.x)).add(w.y);
        const slope = dir.mul(A.mul(th.cos()));
        n0.subAssign(vec3(slope.x, A.mul(w.z).mul(th.sin()), slope.y));
      });
    }).Else(() => {
      n0.assign(vertexNormal);
    });
    const bankUV = p.sub(vec2(rect.x, rect.y)).mul(vec2(rect.z, rect.w));
    const edge = bankUV.sub(0.5).abs();
    const bank = shore.sample(bankUV);
    const dist = edge.x.max(edge.y).greaterThan(0.5).select(float(28), bank.r.mul(32).sub(4));
    const { near, crest } = bands.arrival(p, dist, bank.a.mul(2).sub(1), reach);
    const drift = wind.mul(clock);
    const current = mapped.gb.mul(255).sub(128).div(127).mul(speed).add(flow);
    const phase = clock.div(2.5).fract();
    const layer = (offset: number) => {
      const xz = p.sub(current.mul(phase.add(offset).fract()).mul(2.5));
      const rotated = vec2(xz.dot(vec2(0.8, -0.6)), xz.dot(vec2(0.6, 0.8)));
      const a = ripple
        .sample(xz.sub(drift.mul(0.42)).div(scale.mul(2.4)).add(offset))
        .rg.mul(2)
        .sub(1);
      const b = ripple
        .sample(rotated.sub(drift.mul(0.3)).div(scale.mul(0.7)).add(offset))
        .rg.mul(2)
        .sub(1);
      return a.add(vec2(b.dot(vec2(0.8, 0.6)), b.dot(vec2(-0.6, 0.8))).mul(0.65));
    };
    // Wind-aligned patches break up glassy water at high calm.
    const wd = wind.add(vec2(0.0001, 0)).normalize();
    const pw = vec2(p.dot(wd).sub(clock.mul(0.9)), p.dot(vec2(wd.y.negate(), wd.x)));
    const q = pw.div(vec2(130, 40)).add(
      ripple
        .sample(pw.div(vec2(230, 95)).add(0.37))
        .ba.sub(0.5)
        .mul(vec2(0.55, 0.3)),
    );
    const noise = ripple
      .sample(q)
      .b.mul(0.6)
      .add(ripple.sample(q.mul(3.1).add(0.19)).a.mul(0.4))
      .sub(0.5)
      .mul(1.7)
      .add(0.5);
    const threshold = paws.add(smoothstep(10, 70, eye.length()).oneMinus().mul(0.12));
    const mask = paws
      .lessThanEqual(-0.12)
      .select(
        float(1),
        paws
          .greaterThanEqual(1)
          .select(float(0), smoothstep(threshold.sub(0.08), threshold.add(0.26), noise)),
      );
    const shim = mask
      .mul(smoothstep(-0.12, 0.15, paws))
      .mul(amount.greaterThanEqual(0.001).select(1, 0));
    const rippleAmount = amount
      .mul(mask)
      .max(chop)
      .mul(mix(1, smoothstep(0.2, 3, depth), shelter));
    const strength = rippleAmount.add(breath);
    // Two staggered grids. Skip the hash and wave profile for dry or distant water.
    const rainK = rain.mul(smoothstep(35, 70, eye.length()).oneMinus());
    const drops = vec3(0).toVar();
    If(rainK.greaterThan(0.001), () => {
      for (const i of [0, 1]) {
        const g = p.div(0.85).add(vec2(i * 0.37, i * 0.61));
        const id = g.floor().add(i * 17);
        const h = vec3(id, id.x).mul(0.1031).fract();
        const hash = h.add(h.dot(h.yzx.add(33.33)));
        const seed = hash.x.add(hash.y).mul(hash.z).fract();
        const centre = vec2(13.7, 71.3).mul(seed).fract().sub(0.5).mul(0.5);
        const age = clock.mul(0.85).add(seed).fract();
        const delta = g.fract().sub(0.5).sub(centre);
        const radius = delta.length();
        const offset = radius.sub(age.mul(0.42));
        const life = age.oneMinus();
        const x = offset.div(0.12);
        const bump = x.mul(x).oneMinus().max(0);
        const ring = offset
          .mul(55)
          .sin()
          .mul(bump)
          .mul(bump)
          .mul(life)
          .mul(life)
          .mul(smoothstep(0.35, 0.5, radius).oneMinus());
        drops.addAssign(vec3(delta.div(radius.max(0.001)).mul(ring), ring.abs()).mul(rainK));
      }
    });
    const wakeUV = p.sub(wakeRect.xy).div(wakeRect.z).add(0.5);
    const field =
      host.wake === false
        ? vec4(0)
        : wakeUV.sub(0.5).abs().lessThan(0.5).all().select(wakeMap.sample(wakeUV), vec4(0));
    let wk = field.rgb;
    let facingWake = wk.xy.dot(V.xz.mul(3.2).sub(L.xz.mul(2)));
    let focusGain: Node<"float"> = float(1);
    if (patch) {
      const local = patch.sample(p);
      facingWake = facingWake.mul(local.w.oneMinus());
      const focus = local.x.mul(11).sub(local.yz.dot(L.xz).mul(3.2));
      focusGain = focus.div(focus.abs().mul(1.65).add(1)).mul(mapped.a.mul(0.45).add(0.55)).add(1);
      const steep = local.yz.length();
      const tilt = local.yz.mul(float(2.25).div(steep.mul(4).add(1)));
      const lace = smoothstep(0.12, 0.35, steep)
        .mul(smoothstep(0.006, 0.055, local.x))
        .mul(0.26);
      wk = wk.mul(local.w.oneMinus()).add(vec3(tilt, lace.add(field.a.mul(local.w))));
    }
    const slope = mix(
      layer(0),
      layer(0.5),
      phase.mul(2).sub(1).abs().mul(speed.greaterThan(0.001).select(1, 0)),
    )
      .mul(strength.mul(0.32))
      .add(drops.xy.mul(0.6))
      .add(wk.xy)
      .add(bank.gb.mul(2).sub(1).mul(crest.mul(0.12)));
    const rough = rippleAmount.add(rainK.mul(0.5)).add(wk.xy.length().mul(2)).saturate();
    const ns = n0.normalize();
    const n = ns.sub(vec3(slope.x, 0, slope.y)).normalize();
    const fresnel = pow(n.dot(V).max(0).add(rough.mul(0.14)).min(1).oneMinus(), 5)
      .mul(0.98)
      .add(0.02);
    const boost = mirror
      .mul(mask.mul(-0.75).add(1).add(shim.mul(0.5)))
      .mul(rough.mul(0.6).mul(shim.mul(0.7).oneMinus()).oneMinus());
    const F = mix(fresnel, 1, boost).mul(reflection).saturate();
    const R = reflect(V.negate(), n);
    const sd = vec3(R.x, R.y.abs(), R.z).dot(L).max(0);
    const analytic = mix(horizon, sky, pow(R.y.abs(), 0.55)).add(
      sun.mul(pow(sd, 900).mul(6).add(pow(sd, 12).mul(0.08))),
    );
    // Project the undisplaced plane and stretch ripples along the view.
    const projected = projection.mul(vec4(original.x, level, original.y, 1));
    const fw = V.xz.negate().add(0.00001).normalize();
    const tilt = n.xz.sub(ns.xz.mul(0.5));
    const side = tilt.dot(vec2(fw.y.negate(), fw.x)).mul(V.y.mul(0.75).add(0.25));
    const offset = vec2(side, tilt.dot(fw)).mul(distort.mul(0.42));
    const uvMirror = projected.xy.div(projected.w.max(0.00001)).add(offset).clamp(0.002, 0.998);
    const bias = blur.add(mask.mul(mirror).mul(1.6)).add(rough.mul(3));
    const reflected = reflectionMap.sample(vec2(uvMirror.x, uvMirror.y.oneMinus())).bias(bias).rgb;
    const refl = mix(
      mix(analytic, reflected, planar),
      mix(horizon, sky, 0.4),
      shim.mul(0.3).mul(smoothstep(80, 320, eye.length()).mul(0.65).oneMinus()),
    );
    const vh = V.xz.add(0.00001).normalize();
    const back = vh.dot(L.xz.add(0.00001).normalize().negate()).max(0);
    const face = n.xz.dot(vh).mul(5).add(0.15).saturate();
    const transmission = scatter
      .mul(back.mul(back).mul(0.3).add(0.05))
      .mul(face)
      .mul(mapped.a)
      .mul(smoothstep(-0.02, 0.12, L.y));
    const body = mix(shallow, deep, exp(absorb.mul(depth).mul(-1.4)).oneMinus())
      .mul(bodyLight)
      .mul(mix(0.55, 1, mapped.a))
      .add(sun.rgb.mul(shallow.rgb).mul(0.04).mul(ns.dot(L).max(0)).mul(mapped.a))
      .add(sun.rgb.mul(shallow.rgb).mul(transmission));
    const cosT = float(1).sub(V.y.mul(V.y).oneMinus().div(1.777)).sqrt();
    const scene = opaqueHit(depth, V, n, eye.length(), DEFAULT_BED.refract);
    const visibility = visibilityAt(scene.hit, cosT, absorb);
    const bedXZ = p.add(
      n.xz
        .mul(DEFAULT_BED.refract)
        .sub(V.xz.div(V.y.max(0.3)).mul(0.75))
        .mul(depth.min(2.5)),
    );
    const uv = bedXZ.add(n.xz.mul(0.42)).div(DEFAULT_BED.tileM);
    const bedColor = bed
      .sample(uv)
      .rgb.mul(vec3(...new Color(DEFAULT_BED.tint).toArray()))
      .add(vec3(...new Color(DEFAULT_BED.add).toArray()));
    const sunlight = sun.mul(L.y.max(0)).mul(mapped.a);
    const lit = bedColor
      .mul(bodyLight.mul(0.9).add(sunlight.mul(0.22)))
      .mul(DEFAULT_BED.gain)
      .toVar();
    If(caustics.greaterThan(0).and(eye.length().lessThan(60)).and(depth.lessThan(1.5)), () => {
      const a = ripple.sample(bedXZ.div(4.1).add(clock.mul(vec2(0.021, 0.013)))).b;
      const b = ripple.sample(bedXZ.div(2.9).sub(clock.mul(vec2(0.017, -0.011)))).a;
      const beam = a
        .sub(b)
        .abs()
        .oneMinus()
        .pow(14)
        .mul(caustics)
        .mul(smoothstep(25, 60, eye.length()).oneMinus())
        .mul(smoothstep(0.6, 3, depth).mul(0.7).oneMinus());
      lit.addAssign(bedColor.mul(sunlight).mul(beam));
    });
    const bedK = smoothstep(DEFAULT_BED.edgeLoM, DEFAULT_BED.edgeHiM, depth).max(scene.weight);
    const under = mix(body, mix(lit, scene.color, scene.weight), visibility);
    const clear = smoothstep(1.45, 2.65, scene.hit)
      .oneMinus()
      .mul(smoothstep(0.045, 0.28, V.y))
      .mul(1 - MathUtils.smoothstep(DEFAULT_BED.absorbMul, 0.65, 1.1));
    // At the shallow edge the painted bed fades out. The remaining
    // water column scatters only the fraction absorbed on the return path.
    const column = exp(absorb.mul(depth.div(cosT.max(0.05)).add(depth)).negate()).oneMinus();
    const water = mix(
      mix(body.mul(column), refl, F).add(horizon.rgb.mul(drops.z).mul(0.12)),
      mix(
        mix(under, under.mul(vec3(0.57, 1.18, 1.07)).add(body.mul(0.22)), clear),
        refl,
        F.mul(clear.mul(0.88).oneMinus()),
      ),
      bedK,
    );
    const shelf = smoothstep(shelfDepth.sub(0.7), shelfDepth.add(0.55), depth.max(dist.mul(0.41)));
    const tint = mix(
      shallow.rgb.mul(vec3(0.55, 1.28, 1.08)),
      deep.rgb.mul(vec3(0.8, 0.92, 1.12)),
      shelf,
    ).mul(shoreLight.rgb);
    const clarity = smoothstep(0.07, 0.52, V.y).mul(smoothstep(4.5, 9, dist).oneMinus());

    const ramp = mix(water, tint, clarity.mul(shelf.mul(0.33).add(0.21).add(near.mul(0.1)))).add(
      shallow.rgb.mul(bodyLight.rgb).mul(crest.mul(0.15)),
    );
    const join = smoothstep(0, 0.85, dist)
      .oneMinus()
      .mul(smoothstep(36, 84, eye.length()).oneMinus());
    const foot = mix(
      sheet.rgb.mul(shoreLight.rgb),
      refl,
      pow(V.y.saturate().oneMinus(), 4).mul(0.18).add(0.012),
    );
    const base = mix(ramp, foot, join.mul(0.89)).mul(
      facingWake.div(facingWake.abs().mul(1.65).add(1)).add(1),
    );
    const spec = pow(n.dot(L.add(V).normalize()).max(0), shine)
      .mul(shine.add(8))
      .div(70)
      .min(3)
      .mul(0.6);
    const highlight = sun
      .mul(spec)
      .mul(glitter)
      .mul(smoothstep(0.02, 0.12, strength.mul(0.4).add(wk.xy.length().mul(0.3))))
      .mul(mapped.a)
      .mul(smoothstep(-0.02, 0.05, L.y));
    const coverage = bands.coverage(
      p,
      dist,
      depth,
      eye.length(),
      current,
      clock,
      drift,
      near,
      crest,
      scene.opaqueGap,
      wk.z.mul(wakeFoam),
    );
    const foamLight = bodyLight.rgb
      .mul(0.95)
      .add(sun.rgb.mul(L.y.max(0)).mul(0.22).mul(mapped.a))
      .mul(vec3(0.95, 0.97, 1));
    const sparks = ripple
      .sample(p.div(1.3).add(clock.mul(0.05)))
      .a.mul(0.55)
      .add(ripple.sample(p.div(0.47).sub(clock.mul(0.03))).b.mul(0.45));
    const wakeLight = glow.rgb
      .mul(wk.z.min(1))
      .mul(smoothstep(0.42, 0.8, sparks).mul(0.4).add(0.03));
    const foamColor = mix(foamLight, shoreLight.rgb, coverage.shore);
    return vec4(
      mix(
        mix(
          (patch ? base.mul(focusGain) : base).add(highlight).add(wakeLight),
          foamColor,
          coverage.alpha,
        ),
        fog,
        exp(eye.dot(eye).mul(density).mul(density).negate()).oneMinus(),
      ),
      1,
    );
  });
  function setPatch(field?: InteractiveField) {
    patch = field;
    material.positionNode = position();
    material.fragmentNode = fragment();
    material.needsUpdate = true;
  }
  setPatch();
  function update(env: WaterEnv, shoreWhite: number) {
    bands.update();
    shoreLight.value.copy(env.bodyLight).lerp(white, shoreWhite);
    const k = sim.look,
      d = deriveCalm(calmAt(k, sim.time));
    glow.value.set(k.glowColor).multiplyScalar(k.wakeGlow);
    wakeFoam.value = k.wakeFoam;
    clock.value = sim.time;
    swell.value = d.swell * k.swell;
    fade.value = k.swellDepth;
    shallow.value.set(k.shallow);
    deep.value.set(k.deep);
    caustics.value = sim.settings.full ? DEFAULT_BED.caustics : 0;
    absorb.value = k.absorb;
    blur.value = d.blur;
    distort.value = d.distort;
    reflection.value = k.reflection;
    glitter.value = d.glitter * k.glitter;
    shine.value = d.shininess;
    const wr = (k.windDirDeg * Math.PI) / 180,
      fr = (k.flowDirDeg * Math.PI) / 180;
    wind.value.set(Math.cos(wr), Math.sin(wr));
    speed.value = k.flowSpeed;
    flow.value
      .set(Math.cos(fr), Math.sin(fr))
      .multiplyScalar(mappedFlow(host.shore) ? 0 : k.flowSpeed);
    scale.value = 3.5 * k.rippleScale;
    full.value = sim.settings.full ? 1 : 0;
    rain.value = k.rain;
    amount.value = d.ripple;
    chop.value = k.chop;
    paws.value = d.paws;
    mirror.value = k.mirrorBoost * d.glass;
    scatter.value = sim.settings.full ? k.scatter : 0;
    shelfDepth.value = k.shore.shelf;
    reach.value = k.shore.reach;
    if (host.shore?.ramp?.sheet) sheet.value.set(host.shore.ramp.sheet);
    else sheet.value.copy(shallow.value).multiply(sheetTint).multiplyScalar(0.33);
    breath.value = 0.025;
    shelter.value = k.shelter;
    bodyLight.value.copy(env.bodyLight);
    sky.value.copy(env.skyZenith);
    horizon.value.copy(env.skyHorizon);
    sun.value.copy(env.sunColor);
    light.value.set(env.sunDir.x, env.sunDir.y, env.sunDir.z, 0);
    fog.value.copy(env.fogColor);
    density.value = env.fogDensity;
  }
  return {
    film: terrainFilm(sim, bands, shore, ripple, sheet.rgb, shoreLight.rgb, horizon.rgb, sky.rgb),
    planar,
    map,
    shore,
    material,
    setPatch,
    update,
    dispose() {
      bands.dispose();
      ripple.value.dispose();
      bed.value.dispose();
      material.dispose();
    },
  };
}
