import { float, mix, pow, smoothstep, texture, uniform, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { presetWaves } from "../core/presets.js";
import type { Simulation } from "../core/simulation.js";
import { SURF_BREAK, SURF_DRAIN, SURF_HEIGHT, SURF_S0 } from "../core/surf.js";
import type { createContacts } from "../webgl2/contacts.js";
import { makeFoamTexture } from "../webgl2/textures.js";
import { foamReader } from "./foamMap.js";

type Scalar = Node<"float">;
type Point = Node<"vec2">;
export function shoreline(sim: Simulation, contacts: ReturnType<typeof createContacts>) {
  const { contactOrigin, tContact } = contacts.contactUniforms;
  const origin = uniform(contactOrigin.value),
    contactMap = texture(tContact.value),
    foam = texture(makeFoamTexture());
  const carry = foamReader(foam);
  /** Height (m) of the still water. */
  const level = uniform(sim.level);
  const strength = uniform(0);
  const runLength = uniform(0),
    cycles = uniform(0),
    rate = uniform(0),
    incidence = uniform(0),
    variation = uniform(0),
    amplitude = uniform(0),
    crowding = uniform(0),
    reach = uniform(1);
  const foamStrength = uniform(0),
    erosion = uniform(1),
    full = uniform(0),
    contactFoam = uniform(0);
  function update() {
    const { look, time, settings } = sim;
    const s = look.shore;
    const forcing = presetWaves(look, time);
    level.value = sim.level;
    strength.value = forcing.strength;
    runLength.value = (settings.full ? s.run : Math.min(0.6, s.run)) * strength.value;
    cycles.value = sim.cycles;
    rate.value = (2 * Math.PI * s.period) / s.setPeriod;
    incidence.value = s.incidence;
    variation.value = s.variation;
    amplitude.value = (s.amplitude * strength.value) / 0.35;
    crowding.value = s.crowding;
    reach.value = s.reach;
    foamStrength.value = look.shoreFoam * strength.value;
    erosion.value = s.erosion;
    full.value = settings.full ? 1 : 0;
    contactFoam.value = settings.contactFoam ? 1 : 0;
  }
  // TSL twin of core/surf.ts.
  function surfClock(p: Point, at: Scalar = cycles) {
    const patch = p
      .dot(vec2(0.213, -0.161))
      .add(p.dot(vec2(0.155, 0.31)).sin().mul(0.7))
      .sin();
    const along = p.dot(vec2(0.037, 0.053)).add(patch.mul(0.12)).mul(0.4);
    const set = p.dot(vec2(0.29, 0.19)).add(patch);
    const clock = at
      .add(along.mul(incidence))
      .add(rate.mul(at).add(set).sin().mul(variation).mul(0.2));
    return { clock, set, patch };
  }
  type Clock = ReturnType<typeof surfClock>;
  function boreEnergy(n: Scalar, c: Clock, exposure: Scalar) {
    const group = rate.mul(n).add(c.set).sub(1.1).sin().mul(0.27).add(0.8).add(c.patch.mul(0.08));
    const single = n.mul(0.618034).fract().mul(0.4).add(0.8);
    return group.mul(single).sub(1).mul(variation).add(1).mul(exposure.mul(0.19).add(1));
  }
  /** Travelling crests: height (m), gradient along the seaward direction, whitewater, near. */
  function surf(p: Point, sd: Scalar, depth: Scalar, exposure: Scalar, at: Scalar = cycles) {
    const height = amplitude.mul(SURF_HEIGHT);
    const shoal = smoothstep(0, reach, sd).oneMinus();
    const c = surfClock(p, at);
    const root = sd.max(0).add(SURF_S0).sqrt();
    const psi = c.clock.add(crowding.mul(root.sub(Math.sqrt(SURF_S0))));
    const n = psi.floor(),
      g = psi.sub(n);
    const a = boreEnergy(n, c, exposure),
      b = boreEnergy(n.add(1), c, exposure);
    const local = mix(a, b, g);
    const raw = height.mul(shoal).mul(local).mul(0.7);
    const cap = depth.mul(SURF_BREAK);
    const breaking = smoothstep(0.4, 0.9, raw.div(cap.max(1e-6)));
    const scale = cap.div(raw.max(1e-5)).min(1);
    const front = breaking.mul(-0.36).add(0.5);
    const back = g.lessThan(front.oneMinus());
    const ub = g.div(front.oneMinus()).oneMinus();
    const uf = g.sub(1).add(front).div(front);
    const profile = back.select(
      a.mul(ub).mul(ub).mul(ub.mul(-2).add(3)),
      b.mul(uf).mul(uf).mul(uf.mul(-2).add(3)),
    );
    const rise = back.select(
      a.mul(ub).mul(ub.oneMinus()).mul(-6).div(front.oneMinus()),
      b.mul(uf).mul(uf.oneMinus()).mul(6).div(front),
    );
    const on = shoal.greaterThan(0).and(depth.greaterThan(0)).and(height.greaterThan(0));
    const amp = on.select(height.mul(shoal).mul(scale), float(0));
    const tail = g.div(0.6).oneMinus().max(0);
    const foam = on.select(
      breaking.mul(
        smoothstep(front.mul(-0.7).add(1), 1, g).mul(b).add(tail.mul(tail).mul(a)).mul(0.75).min(1),
      ),
      float(0),
    );
    return {
      height: amp.mul(profile.sub(local.mul(0.5))),
      slope: amp.mul(rise).mul(crowding).div(root.mul(2)),
      crest: foam,
      near: on.select(shoal.mul(local), float(0)),
    };
  }
  /** Where crests break (webgl2/swash.ts surfFoam): new foam, what the last crest left, phase. */
  function surfFoam(sd: Scalar, depth: Scalar, exposure: Scalar, c: Clock) {
    const psi = c.clock.add(crowding.mul(sd.max(0).add(SURF_S0).sqrt().sub(Math.sqrt(SURF_S0))));
    const shoal = smoothstep(0, reach, sd).oneMinus();
    const n = psi.floor(),
      g = psi.sub(n);
    const a = boreEnergy(n, c, exposure),
      b = boreEnergy(n.add(1), c, exposure);
    const raw = amplitude
      .mul(SURF_HEIGHT)
      .mul(shoal)
      .mul(mix(a, b, g))
      .mul(0.7);
    const breaking = smoothstep(0.4, 0.9, raw.div(depth.mul(SURF_BREAK).max(1e-5)));
    const front = breaking.mul(-0.36).add(0.5);
    // The lip spills down the face. Just behind the crest the source dies and the residue is left.
    const lip = smoothstep(front.mul(-0.6).add(1), 1, g)
      .mul(b)
      .add(smoothstep(0, 0.1, g).oneMinus().mul(a));
    return {
      born: breaking.mul(lip.min(1)),
      left: breaking.mul(a).mul(g.mul(-1.3).exp()),
      psi,
    };
  }
  /** Speed of the front in metres inland per cycle (core/surf.ts boreSpeed). */
  function boreSpeed(age: Scalar, energy: Scalar, peak: Scalar) {
    const reach = runLength.mul(energy);
    const p = peak.max(1e-6),
      drain = p.mul(SURF_DRAIN);
    const u = age.sub(peak).div(drain);
    const back = u.lessThan(1).select(reach.mul(u).mul(-2).div(drain), float(0));
    const up = reach.mul(2).mul(age.div(p).oneMinus()).div(p);
    return reach
      .greaterThan(0)
      .and(age.greaterThanEqual(0))
      .select(age.lessThan(peak).select(up, back), float(0));
  }
  /** New foam at a running front while the carried foam map is on (webgl2/swash.ts runFoam). */
  function runFoam(age: Scalar, peak: Scalar) {
    const u = age.div(peak.max(1e-4));
    return age.lessThan(0).select(
      float(0),
      u
        .min(1)
        .mul(-0.7)
        .add(1)
        .mul(smoothstep(0.6, 1.05, u).oneMinus()),
    );
  }
  /** The run-up of a bore that reached the waterline `age` cycles ago (core/surf.ts boreFront). */
  function boreFront(age: Scalar, energy: Scalar) {
    const reach = runLength.mul(energy);
    const peak = reach
      .mul(2)
      .mul(crowding)
      .div(2 * Math.sqrt(SURF_S0));
    const up = age.lessThan(peak);
    const u = age.div(peak.max(1e-6)).oneMinus();
    const d = age.sub(peak).div(peak.mul(SURF_DRAIN).max(1e-6));
    const uprush = reach.mul(u.mul(u).oneMinus());
    const drain = d.lessThan(1).select(reach.mul(d.mul(d).oneMinus()), float(0));
    const live = reach.greaterThan(0).and(age.greaterThanEqual(0));
    return {
      front: live.select(up.select(uprush, drain), float(0)),
      mark: live.select(up.select(uprush, reach), float(0)),
      peak,
    };
  }
  /** Foam churned up by the front (core/surf.ts boreFoam). */
  function boreFoam(age: Scalar, peak: Scalar) {
    const p = peak.max(1e-4);
    return smoothstep(0, p.mul(0.3), age)
      .mul(age.div(p).min(1).mul(-0.55).add(1))
      .mul(age.sub(p).div(p.mul(SURF_DRAIN)).saturate().oneMinus());
  }
  function coverage(
    p: Point,
    dist: Scalar,
    depth: Scalar,
    eye: Scalar,
    current: Point,
    clock: Scalar,
    drift: Point,
    near: Scalar,
    crest: Scalar,
    opaqueGap: Scalar,
    clearance: Scalar,
    wake: Scalar,
    spill?: Scalar,
  ) {
    if (sim.host.shore?.foam === false) return { alpha: float(0), shore: float(0) };
    const uv = p.sub(origin).div(64);
    const edge = uv.sub(0.5).abs();
    const painted = contactMap
      .sample(uv)
      .r.mul(smoothstep(0.38, 0.49, edge.x.max(edge.y)).oneMinus());
    // Do not turn the sloping beach into a second contact line. Painted
    // obstacle rings are independent of the depth buffer.
    const objectMask = smoothstep(0.3, 0.9, dist).max(smoothstep(0.035, 0.12, depth));
    const contact = painted.max(
      smoothstep(0.015, 0.28, opaqueGap)
        .oneMinus()
        .mul(smoothstep(35, 55, eye).oneMinus())
        .mul(opaqueGap.greaterThanEqual(-0.002).select(0.68, 0))
        .mul(objectMask)
        // Only something that stands clear of the mapped bed is an object, not the bed itself.
        .mul(smoothstep(0.06, 0.16, clearance))
        .mul(contactFoam),
    );
    // The carried foam replaces the standing line at the waterline and the bubbles lit in place
    // by each crest.
    const lit = carry.rect.w.oneMinus();
    const lip = smoothstep(0, crest.mul(0.42).add(0.25), dist).oneMinus().mul(lit);
    const band = lip
      .mul(near.mul(0.31).add(0.19))
      .max(crest.mul(0.65).mul(lit))
      .mul(smoothstep(24, 85, eye).oneMinus());
    const riffle = smoothstep(0.35, 1, current.length()).mul(
      smoothstep(0.12, 0.9, depth).oneMinus(),
    );
    const ring = contact.mul(
      p.dot(vec2(1.72, 1.16)).add(cycles.mul(6.283)).sin().mul(0.17).add(0.85).add(crest.mul(0.1)),
    );
    const fuv = p.div(1.9).sub(current.mul(clock).mul(0.35)).add(drift.mul(0.03));
    const a = foam.sample(fuv).rgb;
    const fine = foam.sample(fuv.mul(2.3).add(vec2(0.37, clock.mul(0.015)))).rgb;
    const bubbles = a.b.max(fine.b.mul(0.78).mul(full));
    const fm = mix(a.rg, fine.gr, full.mul(0.4));
    // Whitewater on the breaking crests: caused by the waves, not the waterline foam setting.
    const breaking = crest
      .mul(1.3)
      .mul(lit)
      .mul(smoothstep(24, 85, eye).oneMinus());
    // The crest that leaves a wall breaks along its top while it is steep.
    const surge = spill ? breaking.max(spill) : breaking;
    const strength = ring
      .add(wake)
      .add(band.mul(foamStrength).add(riffle).add(surge).mul(0.8))
      .saturate();
    const zone = band.add(contact).add(surge);
    const localFoam = smoothstep(0, 0.06, ring.add(wake));
    const body = mix(fm.y, a.g, localFoam);
    const amt = pow(
      strength.mul(mix(1, body.mul(0.75).add(0.42), smoothstep(0, 0.4, zone))).max(0.00001),
      erosion,
    );
    const lace = mix(fm.x, fm.x.max(fm.y), smoothstep(0.35, 0.9, amt));
    const pattern = mix(lace, bubbles.mul(a.g.mul(0.37).add(0.55)), localFoam);
    // Thin the outer fringe without attenuating independent wakes.
    const fringe = lip.max(surge).max(smoothstep(0.04, 0.52, depth).oneMinus().mul(0.68));
    const alpha = smoothstep(0.88, 1.26, pattern.add(amt.mul(1.3)))
      .mul(smoothstep(0.02, 0.1, amt))
      .mul(body.mul(0.35).add(0.5))
      .min(0.8)
      .mul(mix(fringe.mul(0.82).add(0.18), 1, localFoam))
      .mul(smoothstep(70, 170, eye).oneMinus());
    return { alpha, shore: smoothstep(0, 0.2, zone) };
  }
  return {
    update,
    level,
    surf,
    surfClock,
    boreEnergy,
    boreFront,
    boreFoam,
    boreSpeed,
    surfFoam,
    runFoam,
    carry,
    reach,
    cycles,
    rate,
    variation,
    amplitude,
    strength,
    runLength,
    foam,
    coverage,
    dispose() {
      foam.value.dispose();
      carry.dispose();
    },
  };
}
