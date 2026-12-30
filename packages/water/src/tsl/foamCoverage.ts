import { dFdx, dFdy, float, If, mix, pow, smoothstep, vec2, vec3, vec4 } from "three/tsl";
import type { Node, TextureNode } from "three/webgpu";
import type { Simulation } from "../core/simulation.js";

type Scalar = Node<"float">;
type Point = Node<"vec2">;

/** Texture gradients for use inside a branch that differs per pixel, where they are not defined.
 * three moves a plain variable to where it is first used, but an assignment stays in its place. */
function gradients(uv: Point) {
  const both = vec4(0).toVar();
  both.assign(vec4(dFdx(uv), dFdy(uv)));
  return [both.xy, both.zw] as const;
}

/** Foam on the open water: contact rings, wakes, crests and riffles. It reads the foam texture only
 * where there is some. */
export function foamCoverage(
  sim: Simulation,
  inputs: {
    origin: Point;
    contactMap: TextureNode;
    foam: TextureNode;
    /** 1 while the carried foam map is on */
    carried: Scalar;
    cycles: Scalar;
    foamStrength: Scalar;
    erosion: Scalar;
    full: Scalar;
    contactFoam: Scalar;
  },
) {
  const { origin, contactMap, foam, carried, cycles } = inputs;
  const { foamStrength, erosion, full, contactFoam } = inputs;
  return function coverage(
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
    const lit = carried.oneMinus();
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
    const wide = gradients(fuv);
    const close = fuv.mul(2.3).add(vec2(0.37, clock.mul(0.015)));
    const tight = gradients(close);
    const alpha = float(0).toVar();
    // Below an erosion of 0.34 even no foam at all is lifted over the threshold of the last step.
    const visible = strength.greaterThan(0).or(erosion.lessThan(0.35));
    If(visible.and(eye.lessThan(170)), () => {
      const a = foam.sample(fuv).grad(...wide).rgb;
      const fine = vec3(0).toVar();
      If(full.greaterThan(0), () => {
        fine.assign(foam.sample(close).grad(...tight).rgb);
      });
      const bubbles = a.b.max(fine.b.mul(0.78).mul(full));
      const fm = mix(a.rg, fine.gr, full.mul(0.4));
      const body = mix(fm.y, a.g, localFoam);
      const amt = pow(
        strength.mul(mix(1, body.mul(0.75).add(0.42), smoothstep(0, 0.4, zone))).max(0.00001),
        erosion,
      );
      const lace = mix(fm.x, fm.x.max(fm.y), smoothstep(0.35, 0.9, amt));
      const pattern = mix(lace, bubbles.mul(a.g.mul(0.37).add(0.55)), localFoam);
      // Thin the outer fringe without attenuating independent wakes.
      const fringe = lip.max(surge).max(smoothstep(0.04, 0.52, depth).oneMinus().mul(0.68));
      alpha.assign(
        smoothstep(0.88, 1.26, pattern.add(amt.mul(1.3)))
          .mul(smoothstep(0.02, 0.1, amt))
          .mul(body.mul(0.35).add(0.5))
          .min(0.8)
          .mul(mix(fringe.mul(0.82).add(0.18), 1, localFoam))
          .mul(smoothstep(70, 170, eye).oneMinus()),
      );
    });
    return { alpha, shore: smoothstep(0, 0.2, zone) };
  };
}
