import {
  cameraPosition,
  dFdx,
  dFdy,
  exp,
  Fn,
  float,
  fwidth,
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
  Vector3,
  Vector4,
  type WebGPURenderer,
} from "three/webgpu";
import { lampInputs } from "../core/lamps.js";
import {
  deriveCalm,
  rippleMotion,
  swellUniforms,
  WIND_WAVE_FADE,
  windWaveTable,
} from "../core/params.js";
import { calmAt, presetWaves } from "../core/presets.js";
import { mappedFlow, type Simulation } from "../core/simulation.js";
import { WALL_GLOW } from "../core/walls.js";
import { MAP_DEPTH_RANGE } from "../core/waterMap.js";
import { bedTexture, DEFAULT_BED } from "../webgl2/bed.js";
import { makeRippleTexture } from "../webgl2/textures.js";
import type { WaterEnv } from "../webgl2/waterMaterial.js";
import { FoamTrailMap } from "./foamTrail.js";
import type { InteractiveField } from "./interactive.js";
import { lapFine, lapFoam } from "./lapping.js";
import type { PlanarMirror } from "./reflection.js";
import { shoreline } from "./shore.js";
import { terrainFilm } from "./swash.js";
import { opaqueHit, shallowGap, visibilityAt } from "./transmission.js";
import type { WakeField } from "./wakeField.js";
import { type WallNodes, wallNodes } from "./walls.js";

export function surface(
  sim: Simulation,
  contacts: Parameters<typeof shoreline>[1],
  reflectionPass: PlanarMirror,
  field: WakeField,
  optics: import("../webgpu.js").WaterOptions["optics"] = {},
) {
  const lamps = lampInputs(optics.lamps);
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
  const sand = uniform(0);
  material.side = DoubleSide;
  material.fog = false;
  const { bounds: b, host } = sim;
  const map = texture(),
    shore = texture(),
    shelfDepth = uniform(1),
    sheet = uniform(new Color()),
    scatter = uniform(0),
    paws = uniform(0),
    chop = uniform(0),
    mirror = uniform(0),
    ripple = texture(makeRippleTexture()),
    bed = texture(bedTexture());
  const rect = new Vector4(b.x0, b.z0, 1 / b.sizeX, 1 / b.sizeZ);
  const { level } = bands;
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
    rippleSpeed = uniform(new Vector3(0.74, 0.4, 0.34)),
    ripplePeriod = uniform(new Vector2(2.4, 1.3)),
    rain = uniform(0),
    amount = uniform(0),
    shelter = uniform(0),
    breath = uniform(0);
  const waves = swellUniforms();
  // Wind waves: the same table and formula as surface.glsl.ts and params.ts windWaveHeight().
  const windWave = uniform(new Vector4(1, 0, 0, 0)),
    grid = uniform(new Vector2(0.2, 0.0327));
  type Scalar = Node<"float">;
  const windShelter = (depth: Scalar) =>
    smoothstep(0.05, 0.5, depth).mul(mix(1, smoothstep(0.2, 3, depth), windWave.w.mul(0.5)));
  const windWaves = (xz: Node<"vec2">, amp: Scalar, spacing: Scalar) => {
    let height: Scalar = float(0);
    let slope: Node<"vec2"> = vec2(0);
    for (const v of windWaveTable) {
      const d = vec2(
        windWave.x.mul(v.cos).sub(windWave.y.mul(v.sin)),
        windWave.x.mul(v.sin).add(windWave.y.mul(v.cos)),
      );
      const fade = smoothstep(v.length * WIND_WAVE_FADE[0], v.length * WIND_WAVE_FADE[1], spacing);
      const A = amp.mul(v.amp).mul(fade.oneMinus());
      const th = xz.dot(d).mul(v.k).sub(clock.mul(v.omega)).add(v.phase);
      height = height.add(A.mul(th.sin()));
      slope = slope.add(d.mul(A.mul(v.k).mul(th.cos())));
    }
    return { height, slope };
  };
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
  let walls: WallNodes | undefined;
  let trail: FoamTrailMap | undefined;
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
    // Real height where the grid can carry the wave (CPU twin: waterAt).
    const lift = windWaves(
      modelWorldMatrix.mul(vec4(p, 1)).xz,
      windWave.z.mul(windShelter(depth)),
      positionGeometry.xz.length().mul(grid.y).max(grid.x),
    );
    p.y.addAssign(lift.height);
    normal.subAssign(vec3(lift.slope.x, 0, lift.slope.y));
    if (walls) {
      const { back, lapping } = walls.waves(
        modelWorldMatrix.mul(vec4(p, 1)).xz.toVar(),
        depth,
        windWave.z.mul(windShelter(depth)),
        amp,
        positionGeometry.xz.length().mul(grid.y).max(grid.x),
      );
      p.y.addAssign(back.x.add(lapping.x));
      const slope = back.yz.add(lapping.yz);
      normal.subAssign(vec3(slope.x, 0, slope.y));
    }
    // Travelling surf crests, height-limited by the depth (CPU twin: core/surf.ts surfWave).
    const bankUV = initial.sub(vec2(rect.x, rect.y)).mul(vec2(rect.z, rect.w));
    const outside = bankUV.sub(0.5).abs();
    const bankV = shore.sample(bankUV).level(float(0));
    const surf = bands.surf(initial, bankV.r.mul(32).sub(4), depth, bankV.a.mul(2).sub(1));
    p.y.addAssign(outside.x.max(outside.y).greaterThan(0.5).select(float(0), surf.height));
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
      const lit = windWaves(p, windWave.z.mul(windShelter(depth)), fp.x.max(fp.y)).slope;
      n0.subAssign(vec3(lit.x, 0, lit.y));
    }).Else(() => {
      n0.assign(vertexNormal);
    });
    const bankUV = p.sub(vec2(rect.x, rect.y)).mul(vec2(rect.z, rect.w));
    const edge = bankUV.sub(0.5).abs();
    const bank = shore.sample(bankUV);
    const dist = edge.x.max(edge.y).greaterThan(0.5).select(float(28), bank.r.mul(32).sub(4));
    // Travelling crests (core/surf.ts): the slope lights each crest, the foam marks where it breaks.
    const surfAt = bands.surf(p, dist, depth, bank.a.mul(2).sub(1));
    const { near } = surfAt;
    const crest = surfAt.crest.mul(bands.strength);
    const drift = wind.mul(clock);
    const current = mapped.gb.mul(255).sub(128).div(127).mul(speed).add(flow);
    // One ripple layer (waterMaterial.ts rippleLayer): it travels at its own phase speed, is
    // advected by the current, and re-forms every `period` s from two crossfaded phases whose
    // restarts jump to a fresh part of the tile. The blend keeps the slope variance.
    const rippleLayer = (
      xz: Node<"vec2">,
      stream: Node<"vec2">,
      vel: Node<"vec2">,
      tile: Node<"float">,
      period: Node<"float">,
      salt: number,
    ) => {
      const c0 = clock.div(period).add(salt);
      const c1 = c0.add(0.5);
      const p0 = c0.fract();
      const j0 = c0.floor().mul(vec2(0.618, 0.414)).add(salt).fract();
      const j1 = c1
        .floor()
        .mul(vec2(0.618, 0.414))
        .add(salt + 0.5)
        .fract();
      const base = xz.sub(vel.mul(clock));
      const a0 = ripple
        .sample(
          base
            .sub(stream.mul(p0.mul(period)))
            .div(tile)
            .add(j0),
        )
        .rg.mul(2)
        .sub(1);
      const a1 = ripple
        .sample(
          base
            .sub(stream.mul(c1.fract().mul(period)))
            .div(tile)
            .add(j1),
        )
        .rg.mul(2)
        .sub(1);
      const w = p0.mul(2).sub(1).abs();
      return mix(a0, a1, w).div(w.mul(w).add(w.oneMinus().mul(w.oneMinus())).sqrt());
    };
    const rotate = (v: Node<"vec2">) => vec2(v.dot(vec2(0.8, -0.6)), v.dot(vec2(0.6, 0.8)));
    const large = rippleLayer(
      p,
      current,
      wind.mul(rippleSpeed.x),
      scale.mul(2.4),
      ripplePeriod.x,
      0,
    );
    const fine = rippleLayer(
      rotate(p),
      rotate(current),
      wind.mul(rippleSpeed.y),
      scale.mul(0.7),
      ripplePeriod.y,
      0.37,
    );
    const rippleSlope = large.add(
      vec2(fine.dot(vec2(0.8, 0.6)), fine.dot(vec2(-0.6, 0.8))).mul(0.65),
    );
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
        const g = p.div(0.43 + i * 0.11).add(vec2(i * 0.37, i * 0.61));
        const id = g.floor().add(i * 17);
        const h = vec3(id, id.x).mul(0.1031).fract();
        const hash = h.add(h.dot(h.yzx.add(33.33)));
        const seed = hash.x.add(hash.y).mul(hash.z).fract();
        const cycle = clock.mul(seed.mul(0.45).add(0.81)).add(seed);
        const shift = vec2(0.618, 0.414).mul(cycle.floor());
        const centre = vec2(13.7, 71.3).mul(seed).add(shift).fract().sub(0.5).mul(0.32);
        const age = cycle.fract();
        const delta = g.fract().sub(0.5).sub(centre);
        const radius = delta.length();
        const offset = radius.sub(age.mul(0.36));
        const life = age
          .mul(age)
          .oneMinus()
          .mul(smoothstep(0, 0.07, age));
        const x = offset.div(0.15);
        const bump = x.mul(x).oneMinus().max(0);
        const ring = offset
          .mul(74)
          .sin()
          .mul(bump)
          .mul(bump)
          .mul(life)
          .mul(smoothstep(0.27, 0.34, radius).oneMinus());
        drops.addAssign(vec3(delta.div(radius.max(0.001)).mul(ring), ring.abs()).mul(rainK));
      }
    });
    const wakeUV = p.sub(wakeRect.xy).div(wakeRect.z).add(0.5);
    const field =
      host.wake === false
        ? vec4(0)
        : wakeUV.sub(0.5).abs().lessThan(0.5).all().select(wakeMap.sample(wakeUV), vec4(0));
    const ribbon = trail?.read(p).toVar();
    let wk: Node<"vec3"> = ribbon ? vec3(field.xy, field.z.mul(ribbon.z.oneMinus())) : field.rgb;
    let facingWake = wk.xy.dot(V.xz.mul(3.2).sub(L.xz.mul(2)));
    let glint: Node<"float"> = float(0);
    let focusGain: Node<"float"> = float(1);
    if (patch) {
      const local = patch.sample(p);
      facingWake = facingWake.mul(local.w.oneMinus());
      const focus = local.x.mul(11).sub(local.yz.dot(L.xz).mul(3.2));
      focusGain = focus.div(focus.abs().mul(1.65).add(1)).mul(mapped.a.mul(0.45).add(0.55)).add(1);
      if (optics.spectral) {
        const band = local.x.abs();
        const breakup = ripple.sample(p.div(1.65).add(clock.mul(0.012))).b;
        glint = smoothstep(0.004, 0.033, local.yz.dot(V.xz))
          .mul(smoothstep(0.18, 0.67, breakup))
          .mul(smoothstep(0, fwidth(band).add(0.00125), band).oneMinus())
          .mul(0.84);
      }
      const steep = local.yz.length();
      const tilt = local.yz.mul(float(2.25).div(steep.mul(4).add(1)));
      const lace = smoothstep(0.12, 0.35, steep)
        .mul(smoothstep(0.006, 0.055, local.x))
        .mul(0.26);
      wk = wk.mul(local.w.oneMinus()).add(vec3(tilt, lace.add(field.a.mul(local.w))));
    }
    // The ripple's own slope per unit amplitude (none where the ripple is skipped on WebGL2).
    const ripRaw = rippleSlope.mul(strength.greaterThan(0.001).select(1, 0));
    let slope = ripRaw
      .mul(strength.mul(0.32))
      .add(drops.xy.mul(0.19))
      .add(wk.xy)
      .add(bank.gb.mul(2).sub(1).mul(surfAt.slope));
    const print = fp.x.max(fp.y);
    const wall = walls?.waves(p, depth, windWave.z.mul(windShelter(depth)), amp, print);
    if (wall) {
      // Low lights the waves per vertex, so only the fine ripples are new there.
      slope = slope.add(wall.back.yz.add(wall.lapping.yz).mul(full));
      const detail = lapFine(p, wall.lap, print, ripple).toVar();
      slope = slope.add(detail);
      wall.lapping.yz.addAssign(detail);
      facingWake = facingWake.add(wall.lapping.yz.dot(V.xz.mul(3.2).sub(L.xz.mul(2))));
    }
    const rough = rippleAmount.add(rainK.mul(0.5)).add(wk.xy.length().mul(2)).saturate();
    const ns = n0.normalize();
    let n = ns.sub(vec3(slope.x, 0, slope.y)).normalize();
    if (optics.fineGlitter) {
      // Capillaries: a third direction at their own phase speed, carried about by the longer
      // ripples (so they re-form with them), only as strong as the wind.
      const fineDir = vec2(
        wind.x.mul(0.866).sub(wind.y.mul(0.5)),
        wind.x.mul(0.5).add(wind.y.mul(0.866)),
      );
      const detail = ripple
        .sample(
          p
            .sub(fineDir.mul(rippleSpeed.z.mul(clock)))
            .div(1.7)
            .add(ripRaw.mul(0.045)),
        )
        .xy.mul(2)
        .sub(1);
      n = n
        .add(
          vec3(detail.x, 0, detail.y)
            .mul(0.038)
            .mul(rippleAmount.mul(2).min(1))
            .mul(smoothstep(0.008, 0.06, fwidth(p).length()).oneMinus()),
        )
        .normalize();
    }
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
    let tilt = n.xz.sub(ns.xz.mul(0.5));
    // On still water the picture in it breaks up most where a ring passes. Against the wall it
    // keeps still, or the wall's own mirror image would show beside the wall.
    if (wall) tilt = tilt.sub(wall.lapping.yz.mul(mix(-1, 1.5, smoothstep(0.1, 1.1, wall.lap.d))));
    const side = tilt.dot(vec2(fw.y.negate(), fw.x)).mul(V.y.mul(0.75).add(0.25));
    const offset = vec2(side, tilt.dot(fw)).mul(distort.mul(0.42));
    const flat = projected.xy.div(projected.w.max(0.00001));
    const uvMirror = flat.add(optics.spectral ? offset.mul(0.44) : offset).clamp(0.002, 0.998);
    const bias = blur.add(mask.mul(mirror).mul(1.6)).add(rough.mul(3));
    const lookup = reflectionMap.sample(vec2(uvMirror.x, uvMirror.y.oneMinus()));
    const spread = blur.mul(0.45).add(rough).add(mask.mul(mirror).mul(1.6)).exp2();
    const flatUV = vec2(flat.x, flat.y.oneMinus());
    const reflected = (
      optics.spectral
        ? lookup.grad(dFdx(flatUV).mul(spread), dFdy(flatUV).mul(spread))
        : lookup.bias(bias)
    ).rgb;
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
    const scene = opaqueHit(
      depth,
      V,
      n,
      eye.length(),
      DEFAULT_BED.refract,
      optics.bentRay,
      optics.spectral,
    );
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
    let receiver = scene.color;
    if (optics.caustics) {
      const pool = p.sub(V.xz.mul(scene.hit).div(V.y.max(0.01))).add(L.xz.mul(scene.hit).mul(0.67));
      const slope = ripple
        .sample(pool.div(6).add(clock.mul(vec2(0.024, -0.019))))
        .level(float(1))
        .rg.add(ripple.sample(pool.div(4.2).add(clock.mul(vec2(-0.018, 0.013)))).level(float(1)).rg)
        .sub(1);
      const q = pool.mul(1.95).add(slope.mul(0.21));
      const a = ripple.sample(q.div(5.2).add(clock.mul(vec2(0.012, -0.009)))).level(float(0)).b;
      const b = ripple.sample(q.div(3.9).add(clock.mul(vec2(-0.021, 0.016)))).level(float(0)).a;
      const beam = exp(a.sub(b).abs().mul(-39))
        .mul(4)
        .mul(smoothstep(0.65, 1.85, scene.hit).oneMinus())
        .mul(smoothstep(0.02, 0.22, scene.hit))
        .mul(smoothstep(12, 40, eye.length()).oneMinus());
      const light = sunlight
        .mul(beam)
        .mul(1.18 * Math.max(0, optics.causticStrength ?? 1))
        .add(1);
      lit.mulAssign(light);
      receiver = receiver.mul(light);
    } else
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
    const under = mix(body, mix(lit, receiver, scene.weight), visibility);
    const clear = smoothstep(1.45, 2.65, scene.hit)
      .oneMinus()
      .mul(smoothstep(0.045, 0.28, V.y))
      .mul(1 - MathUtils.smoothstep(DEFAULT_BED.absorbMul, 0.65, 1.1));
    // Where the painted bed fades out, the water column scatters only what it absorbs both ways.
    const through = exp(absorb.mul(depth.div(cosT.max(0.05)).add(depth)).negate());
    const gap = shallowGap(through, F, bedK, dist);
    let water = mix(
      mix(body.mul(through.oneMinus()), refl, F),
      mix(
        mix(under, under.mul(vec3(0.57, 1.18, 1.07)).add(body.mul(0.22)), clear),
        refl,
        F.mul(clear.mul(0.88).oneMinus()),
      ),
      bedK,
    );
    if (optics.spectral) {
      const path = scene.hit.mul(absorb).mul(cosT.reciprocal().add(1));
      const pass = exp(vec3(-1.48, -0.74, -0.62).mul(path)).mul(
        smoothstep(0.65, 2.5, scene.hit).oneMinus(),
      );
      const scatter = mix(
        mix(shallow, deep, smoothstep(0.25, 2.45, scene.hit)).mul(bodyLight),
        body,
        smoothstep(1.6, 2.5, scene.hit),
      );
      const floorLight = mix(lit, receiver, scene.weight).mul(1.38);
      const luma = vec3(0.21, 0.72, 0.07);
      const bounce = smoothstep(0.005, 0.23, floorLight.dot(luma));
      const through = mix(scatter.mul(mix(0.48, 1, bounce)), floorLight, pass);
      const gloss = pow(n.dot(V).saturate().oneMinus(), 5)
        .mul(0.962)
        .add(0.038)
        .mul(reflection)
        .saturate();
      const shade = smoothstep(0.025, 0.25, refl.dot(luma))
        .oneMinus()
        .mul(0.76)
        .mul(smoothstep(1, 3, reflection))
        .mul(planar);
      water = mix(water, mix(through, refl, mix(gloss, 1, shade)), bedK);
    }
    // Keep the surface glint even where the bed replaces the whole column.
    water = mix(water, horizon.rgb, drops.z.mul(0.3).saturate());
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
    // Light comes through the thin crest of a wave returning off a wall.
    const glowing = wall
      ? ramp.add(shallow.rgb.mul(bodyLight.rgb).mul(wall.back.w.mul(1.5).min(1).mul(WALL_GLOW)))
      : ramp;
    const join = smoothstep(0, 0.85, dist)
      .oneMinus()
      .mul(smoothstep(36, 84, eye.length()).oneMinus());
    const foot = mix(
      sheet.rgb.mul(shoreLight.rgb),
      refl,
      pow(V.y.saturate().oneMinus(), 4).mul(0.18).add(0.012),
    );
    const surfaceColor = mix(glowing, foot, join.mul(mix(0.89, 0.12, sand)));
    const base = (optics.spectral ? mix(surfaceColor, horizon, glint) : surfaceColor).mul(
      facingWake.div(facingWake.abs().mul(1.65).add(1)).add(1),
    );
    const spec = pow(n.dot(L.add(V).normalize()).max(0), shine)
      .mul(shine.add(8))
      .div(70)
      .min(3)
      .mul(0.6);
    let highlight = sun
      .mul(spec)
      .mul(glitter)
      .mul(smoothstep(0.02, 0.12, strength.mul(0.4).add(wk.xy.length().mul(0.3))))
      .mul(mapped.a)
      .mul(smoothstep(-0.02, 0.05, L.y));
    if (optics.fineGlitter) {
      const dx = dFdx(n),
        dy = dFdy(n);
      const width = dx.dot(dx).add(dy.dot(dy)).mul(0.45).add(0.00024);
      const nh = n
        .dot(
          L.add(V)
            .add(vec3(0, 0.000001, 0))
            .normalize(),
        )
        .max(0);
      const d = width.sub(1).mul(nh).mul(nh).add(1);
      highlight = sun
        .mul(glitter)
        .mul(mapped.a)
        .mul(width.mul(0.024).div(d.mul(d).mul(Math.PI)).min(18))
        .mul(smoothstep(0, 0.1, L.y));
    }
    const across = vec2(V.z.negate(), V.x);
    // The facets that catch a lamp are the ripple faces rising toward the viewer (their normal
    // lifts the reflected ray toward the raised light): glints that re-form with the ripples.
    const grain = ripRaw.dot(V.xz.add(0.00001).normalize());
    const facet = mix(1, smoothstep(-0.1, 0.17, grain).mul(1.55).add(0.09), rough);
    for (const lamp of lamps) {
      const ray = uniform(lamp.position).sub(positionWorld);
      const d2 = ray.dot(ray).max(0.001);
      // Match the rough-water tilt average in the WebGL2 lamp lobe.
      const meanRay = vec3(V.x.negate(), V.y, V.z.negate());
      const error = ray.div(d2.sqrt()).sub(mix(R, meanRay, rough.mul(0.59)));
      const spread = mix(0.025, 0.18, rough);
      const offAxis = ray.xz.div(d2.sqrt()).dot(across);
      const weight = exp(
        error.xz
          .dot(error.xz)
          .mul(mix(-670, -195, rough))
          .sub(offAxis.mul(offAxis).mul(mix(320, 935, rough)))
          .sub(error.y.mul(error.y).div(spread.mul(spread))),
      );
      highlight = highlight.add(
        uniform(lamp.radiance)
          .mul(weight)
          .mul(facet)
          .mul(18)
          .div(d2.add(8))
          .mul(smoothstep(0, 0.2, ray.y)),
      );
    }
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
      depth.add(positionWorld.y).sub(level).sub(scene.below),
      wk.z.mul(wakeFoam),
      wall && smoothstep(0.06, 0.55, wall.back.w).mul(smoothstep(40, 85, eye.length()).oneMinus()),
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
    const torn =
      host.shore?.foam === false
        ? vec2(0, 1)
        : bands.carry.surface(p, dist, depth, crest, eye.length(), bands.reach, L);
    const tornLight = bands.carry.light(shoreLight.rgb, sun.rgb, L, mapped.a).mul(torn.y);
    // Where the sheet thins over the sand only the foam itself stays opaque.
    const film = mix(mix(1, smoothstep(0, 0.18, depth), sand), 1, torn.x);
    const glints = highlight.add(wakeLight);
    const cover = glints.dot(vec3(0.33)).sub(gap).add(1).saturate().max(coverage.alpha).max(0.001);
    const wet = (patch ? base.mul(focusGain) : base).add(glints).div(cover);
    let lively: Node<"vec3"> = mix(wet, foamColor, coverage.alpha);
    if (wall) {
      const laps = lapFoam(p, wall.lap, print, clock, ripple, bands.foam).toVar();
      const foamy = host.shore?.foam === false ? 0 : 1;
      // A crest gathers light on the side that faces the sun and a trough spreads it.
      const focus = wall.lapping.x
        .mul(9)
        .sub(wall.lapping.yz.dot(L.xz.add(0.00001).normalize()).mul(2.4));
      // Foam in still water takes the brightness of the light but keeps the cool tint of the water.
      const lapLight = bodyLight.rgb
        .mul(0.95)
        .add(sun.rgb.mul(L.y.max(0)).mul(0.22).mul(mapped.a))
        .dot(vec3(0.2126, 0.7152, 0.0722))
        .div(cover);
      lively = lively
        .mul(laps.z.mul(-0.36).add(1))
        .mul(focus.div(focus.abs().mul(1.65).add(1)).add(1));
      lively = mix(
        lively,
        mix(shallow.rgb, vec3(0.8, 1, 1), 0.65).mul(lapLight),
        laps.x.mul(0.85 * foamy),
      );
      lively = mix(lively, vec3(0.93, 1, 1).mul(lapLight), laps.y.mul(foamy));
    }
    if (ribbon) {
      const shown = smoothstep(70, 170, eye.length())
        .oneMinus()
        .mul(host.shore?.foam === false ? 0 : 1);
      const lit = bodyLight.rgb
        .mul(0.95)
        .add(sun.rgb.mul(L.y.max(0)).mul(0.22).mul(mapped.a))
        .dot(vec3(0.2126, 0.7152, 0.0722));
      const pale = mix(shallow.rgb, vec3(0.8, 1, 1), 0.45).mul(lit);
      lively = mix(lively, pale, ribbon.y.mul(shown).mul(0.62));
      lively = mix(lively, vec3(0.96, 1, 1).mul(lit), ribbon.x.mul(shown).mul(0.94));
    }
    return vec4(
      mix(
        mix(lively, tornLight, torn.x.div(film.max(1e-4))),
        fog,
        exp(eye.dot(eye).mul(density).mul(density).negate()).oneMinus(),
      ),
      film,
    );
  });
  function setPatch(field?: InteractiveField) {
    patch = field;
    build();
  }
  /** Walls are compiled in, so water without them stays as it is. */
  function setWalls() {
    walls = sim.walls.size ? wallNodes(sim.walls, clock) : undefined;
    wallVersion = sim.walls.version;
    build();
  }
  let wallVersion = sim.walls.version;
  /** Like the walls, the foam trail is compiled in only while a source asks for it. */
  function drawFoamTrail(renderer: WebGPURenderer) {
    if (field.foam !== trail?.geometry.ribbons) {
      trail?.dispose();
      trail = field.foam && new FoamTrailMap(field.foam);
      build();
    }
    trail?.render(renderer);
  }
  function build() {
    material.positionNode = position();
    material.fragmentNode = fragment();
    material.needsUpdate = true;
  }
  setPatch();
  function update(env: WaterEnv, shoreWhite: number) {
    for (const lamp of lamps) lamp.update();
    bands.update();
    shoreLight.value.copy(env.bodyLight).lerp(white, shoreWhite);
    const k = sim.look,
      d = deriveCalm(calmAt(k, sim.time));
    glow.value.set(k.glowColor).multiplyScalar(k.wakeGlow);
    wakeFoam.value = k.wakeFoam;
    clock.value = sim.time;
    if (wallVersion !== sim.walls.version) setWalls();
    walls?.update(sim.time, sim.wind.dirDeg, sim.cycles);
    swell.value = presetWaves(k, sim.time).swell * k.swell;
    const wr0 = (sim.wind.dirDeg * Math.PI) / 180;
    windWave.value.set(Math.cos(wr0), Math.sin(wr0), sim.wind.amp, sim.wind.shelter);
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
    const motion = rippleMotion(k.rippleScale);
    rippleSpeed.value.set(...motion.speed);
    ripplePeriod.value.set(...motion.period);
    full.value = sim.settings.full ? 1 : 0;
    rain.value = k.rain;
    amount.value = d.ripple;
    chop.value = k.chop;
    paws.value = d.paws;
    mirror.value = k.mirrorBoost * d.glass;
    scatter.value = sim.settings.full ? k.scatter : 0;
    shelfDepth.value = k.shore.shelf;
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
    sand,
    bands,
    film: terrainFilm(
      sim,
      bands,
      shore,
      ripple,
      sheet.rgb,
      shoreLight.rgb,
      horizon.rgb,
      sky.rgb,
      sun.rgb,
      light.xyz,
      glitter,
      map,
    ),
    planar,
    map,
    shore,
    material,
    setPatch,
    drawFoamTrail,
    /** Spacing of the surface grid (grid.ts surfaceGrid). */
    setGrid(geometry: { userData: Record<string, unknown> }) {
      grid.value.fromArray(geometry.userData.spacing as [number, number]);
    },
    update,
    dispose() {
      trail?.dispose();
      bands.dispose();
      ripple.value.dispose();
      bed.value.dispose();
      material.dispose();
    },
  };
}
