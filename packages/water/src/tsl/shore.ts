import { float, mix, pow, smoothstep, texture, uniform, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { presetWaves } from "../core/presets.js";
import type { Simulation } from "../core/simulation.js";
import type { createContacts } from "../webgl2/contacts.js";
import { makeFoamTexture } from "../webgl2/textures.js";

type Scalar = Node<"float">;
type Point = Node<"vec2">;
export function shoreline(sim: Simulation, contacts: ReturnType<typeof createContacts>) {
  const { contactOrigin, tContact } = contacts.contactUniforms;
  const origin = uniform(contactOrigin.value),
    contactMap = texture(tContact.value),
    foam = texture(makeFoamTexture());
  const strength = uniform(0);
  const runLength = uniform(0),
    cycles = uniform(0),
    rate = uniform(0),
    incidence = uniform(0),
    variation = uniform(0),
    amplitude = uniform(0),
    crowding = uniform(0);
  const foamStrength = uniform(0),
    erosion = uniform(1),
    full = uniform(0),
    contactFoam = uniform(0);
  let last = -Infinity;
  function update() {
    const { look, time, settings } = sim;
    const s = look.shore;
    const dt = time - last;
    const forcing = presetWaves(look, time);
    strength.value = forcing.strength;
    runLength.value = (settings.full ? s.run : Math.min(0.6, s.run)) * strength.value;
    cycles.value =
      dt >= 0 && dt < 0.5
        ? cycles.value + (dt * forcing.frequency) / s.period
        : (time * forcing.frequency) / s.period;
    last = time;
    rate.value = (2 * Math.PI * s.period) / s.setPeriod;
    incidence.value = s.incidence;
    variation.value = s.variation;
    amplitude.value = (s.amplitude * strength.value) / 0.35;
    crowding.value = s.crowding;
    foamStrength.value = look.shoreFoam * strength.value;
    erosion.value = s.erosion;
    full.value = settings.full ? 1 : 0;
    contactFoam.value = settings.contactFoam ? 1 : 0;
  }
  function groupAt(p: Point, exposure: Scalar) {
    const patch = p
      .dot(vec2(0.213, -0.161))
      .add(p.dot(vec2(0.155, 0.31)).sin().mul(0.7))
      .sin();
    const group = rate
      .mul(cycles)
      .add(p.dot(vec2(0.29, 0.19)))
      .add(patch);
    const along = p.dot(vec2(0.037, 0.053)).add(patch.mul(0.12));
    const wave = cycles.add(along.mul(incidence)).add(group.sin().mul(variation).mul(0.2));
    const energy = (phase: Scalar) =>
      mix(
        1,
        phase
          .sub(1.1)
          .sin()
          .mul(0.23)
          .add(0.82)
          .add(patch.mul(0.11))
          .mul(exposure.mul(0.19).add(1)),
        variation,
      );
    return { wave, group, energy };
  }
  function arrival(p: Point, dist: Scalar, exposure: Scalar, reach: Scalar) {
    const { wave, group, energy } = groupAt(p, exposure);
    const near = smoothstep(0, reach, dist).oneMinus().mul(energy(group));
    const phase = wave.add(dist.max(0).sqrt().mul(crowding)).add(0.08).fract();
    const crest = smoothstep(0, 0.08, phase)
      .mul(smoothstep(0.08, 0.3, phase).oneMinus())
      .mul(near)
      .mul(amplitude);
    return { near, crest };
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
    wake: Scalar,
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
        .mul(contactFoam),
    );
    const lip = smoothstep(0, crest.mul(0.42).add(0.25), dist).oneMinus();
    const band = lip
      .mul(near.mul(0.31).add(0.19))
      .max(crest.mul(0.65))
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
    const strength = ring.add(wake).add(band.mul(foamStrength).add(riffle).mul(0.8)).saturate();
    const zone = band.add(contact);
    const localFoam = smoothstep(0, 0.06, ring.add(wake));
    const body = mix(fm.y, a.g, localFoam);
    const amt = pow(
      strength.mul(mix(1, body.mul(0.75).add(0.42), smoothstep(0, 0.4, zone))).max(0.00001),
      erosion,
    );
    const lace = mix(fm.x, fm.x.max(fm.y), smoothstep(0.35, 0.9, amt));
    const pattern = mix(lace, bubbles.mul(a.g.mul(0.37).add(0.55)), localFoam);
    // Thin the outer fringe without attenuating independent wakes.
    const fringe = lip.max(smoothstep(0.04, 0.52, depth).oneMinus().mul(0.68));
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
    arrival,
    groupAt,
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
    },
  };
}
