import {
  cameraPosition,
  dFdx,
  dFdy,
  Fn,
  float,
  If,
  mix,
  positionWorld,
  reflect,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import type { Node, NodeMaterial, Texture, TextureNode } from "three/webgpu";
import type { Simulation } from "../core/simulation.js";
import { SURF_DRAIN } from "../core/surf.js";
import type { shoreline } from "./shore.js";

type RGB = Node<"vec3">;
type RGBA = Node<"vec4">;
export function terrainFilm(
  sim: Simulation,
  bands: ReturnType<typeof shoreline>,
  shore: TextureNode,
  ripple: TextureNode,
  body: RGB,
  light: RGB,
  horizon: RGB,
  zenith: RGB,
  sun: RGB,
  sunDir: RGB,
  glitter: Node<"float">,
  mapLight: TextureNode,
) {
  const { bounds: b, host } = sim;
  const { cycles, runLength, foam } = bands;
  const opts = host.shore;
  const lace = opts?.foam !== false && opts?.swash !== false && opts?.swash?.lace !== false;
  const installed = new Map<NodeMaterial, () => void>();

  function film(input: RGBA, map?: Texture) {
    return Fn(() => {
      const result = input.toVar();
      const h = positionWorld.y.sub(host.level ?? 0);
      const eye = cameraPosition.sub(positionWorld);
      const face = dFdx(positionWorld).cross(dFdy(positionWorld));
      const flatness = smoothstep(0.82, 0.995, face.y.abs().div(face.length().max(1e-10)));
      const limit = bands.amplitude.mul(0.041).min(0.085).mul(flatness);
      const fade = smoothstep(36, 84, eye.length())
        .oneMinus()
        .mul(smoothstep(-0.35, -0.15, h));
      If(
        h
          .max(0)
          .lessThan(limit)
          .and(h.greaterThan(-0.35))
          .and(fade.greaterThan(0))
          .and(runLength.greaterThan(0)),
        () => {
          const p = positionWorld.xz;
          const st = p.sub(vec2(b.x0, b.z0)).div(vec2(b.sizeX, b.sizeZ));
          const outer = st.sub(0.5).abs();
          const bank = outer.x
            .max(outer.y)
            .greaterThan(0.5)
            .select(vec4(1, 0.5, 0.5, 0.5), shore.sample(st));
          const direction = bank.gb.mul(2).sub(1);
          const height = h.max(0);
          const dry = bank.r
            .mul(-32)
            .add(4)
            .max(0)
            .mul(smoothstep(0, 0.025, height))
            .max(height.mul(runLength).div(limit.max(0.0001)));
          const taper = smoothstep(0.78, 1, height.div(limit.max(0.0001))).oneMinus();
          If(dry.lessThan(1.55), () => {
            // The last three bores that reached the waterline here, oldest first, so a newer
            // bore knows the backwash it runs over (core/surf.ts boreFront).
            const exposure = bank.a.mul(2).sub(1);
            const clockAt = bands.surfClock(p);
            const n0 = clockAt.clock.floor(),
              a0 = clockAt.clock.sub(n0);
            const rip = ripple
              .sample(p.div(4.5).add(cycles.mul(vec2(0.16, -0.23))))
              .rg.mul(2)
              .sub(1);
            const fleck = foam.sample(p.div(2.8)).rg;
            const lacy = fleck.g.mul(0.24).add(0.89).add(fleck.r.mul(0.09));
            const under = h.negate().max(0).mul(6);
            const surf = smoothstep(0.6, 1.1, runLength);
            let cover: Node<"float"> = float(0),
              damp: Node<"float"> = float(0),
              thick: Node<"float"> = float(0),
              older: Node<"float"> = float(-1);
            const rim = float(0).toVar(),
              advect = float(0).toVar();
            for (const j of [2, 1, 0]) {
              const age = a0.add(j);
              const bore = bands.boreFront(age, bands.boreEnergy(n0.sub(j), clockAt, exposure));
              const ins = bore.front.mul(lacy).sub(dry).add(under);
              const live = step(1e-4, bore.front).add(step(1e-4, under)).min(1);
              const c = smoothstep(0, 0.065, ins).mul(live);
              const up = step(age, bore.peak);
              const drain = age.sub(bore.peak).div(bore.peak.max(1e-4).mul(SURF_DRAIN)).saturate();
              // A bore running over the previous backwash churns a wider, brighter foam line.
              const over = up.mul(smoothstep(0, 0.06, older)).mul(smoothstep(-0.02, 0.02, ins));
              const width = mix(
                fleck.g.mul(0.04).add(0.05),
                fleck.g.mul(0.1).add(0.13).add(surf.mul(0.05)),
                up,
              ).mul(over.mul(0.8).add(1));
              const band = smoothstep(0.01, width, ins.sub(width.mul(0.3)).abs())
                .oneMinus()
                .mul(c);
              const edgeFoam = band
                .mul(
                  mix(
                    drain.oneMinus().mul(0.7),
                    age.div(bore.peak.max(1e-4)).mul(-0.55).add(1),
                    up,
                  ),
                )
                .mul(over.mul(0.5).add(1));
              If(edgeFoam.greaterThan(rim), () => {
                rim.assign(edgeFoam);
                advect.assign(bore.front);
              });
              cover = cover.max(c);
              thick = thick.max(smoothstep(0, 0.48, ins).mul(drain.mul(-0.7).add(1)).mul(c));
              const mark = bore.mark.mul(lacy);
              damp = damp.max(
                smoothstep(mark.sub(0.09), mark, dry)
                  .oneMinus()
                  .mul(
                    smoothstep(bore.peak, bore.peak.mul(1 + SURF_DRAIN).add(1.2), age).oneMinus(),
                  ),
              );
              older = older.max(ins.mul(drain.oneMinus()));
            }
            const margin = smoothstep(1.34, 1.55, dry).oneMinus();
            cover = cover.mul(taper).mul(margin);
            damp = damp.mul(taper).mul(margin);
            const view = eye.normalize();
            const gloss = view.y.saturate().oneMinus().pow(4);
            let sand = input.rgb.mul(
              damp
                .max(cover)
                .mul(gloss.mul(-0.08).add(0.28).add(surf.mul(0.26)))
                .oneMinus(),
            );
            const slope = rip.mul(0.19).add(direction.mul(0.12).mul(thick.oneMinus()));
            const normal = vec3(slope.x, 1, slope.y).normalize();
            const reflected = reflect(view.negate(), normal);
            const sky = mix(horizon, zenith, reflected.y.saturate().pow(0.55));
            if (map) {
              const offset = slope.mul(3).sub(view.xz).mul(thick.mul(0.018).add(0.008));
              const grain = texture(map);
              const coord = uniform(map.matrix).mul(vec3(uv(map.channel), 1)).xy;
              sand = sand.mul(
                mix(
                  vec3(1),
                  grain.sample(coord.add(offset)).rgb.div(grain.sample(coord).rgb.max(0.3)),
                  cover,
                ),
              );
            }
            const fresnel = view.dot(normal).saturate().oneMinus().pow(4).mul(0.18).add(0.012);
            const tint = body.mul(light).mul(rip.y.mul(0.13).add(1));
            const sheet = mix(mix(sand, tint, thick.mul(0.24)), sky, fresnel);
            // The retreating film settles to a broader, dimmer reflection.
            const visibility = outer.x
              .max(outer.y)
              .greaterThan(0.5)
              .select(1, mapLight.sample(st).a);
            const micro = ripple
              .sample(p.div(0.67).add(cycles.mul(vec2(-0.13, 0.21))))
              .rg.mul(2)
              .sub(1);
            const wetSlope = rip.mul(0.083).add(micro.mul(0.044));
            const wetR = reflect(view.negate(), vec3(wetSlope.x, 1, wetSlope.y).normalize());
            const alignment = wetR.dot(sunDir).saturate();
            const glint = alignment.pow(48).mul(0.096).add(alignment.pow(340).mul(1.1).mul(cover));
            const sheen = sun
              .mul(glint)
              .mul(gloss)
              .mul(surf)
              .mul(cover.max(damp))
              .mul(visibility)
              .mul(smoothstep(0, 0.05, sunDir.y))
              .mul(glitter.min(1));
            let color = mix(sand, sheet, cover).add(sheen);
            if (lace) {
              // Bubbles ride the front up the beach and are drawn back by the backwash.
              const bubbles = foam.sample(
                p.div(0.94).add(direction.mul(advect).mul(0.64)).add(rip.mul(0.013)),
              ).rg;
              const front = cover
                .mul(
                  smoothstep(
                    surf.mul(-0.13).add(0.58),
                    surf.mul(-0.08).add(0.96),
                    bubbles.r
                      .mul(0.72)
                      .add(bubbles.g.mul(0.24))
                      .add(rim.min(1).mul(fleck.g.mul(0.22).add(0.17))),
                  ),
                )
                .mul(rim.mul(1.6).min(1));
              color = mix(color, light.mul(0.94), front.mul(0.79).mul(bands.strength));
            }
            result.assign(vec4(mix(input.rgb, color, fade), input.a));
          });
        },
      );
      return result;
    })();
  }
  return {
    apply(material: NodeMaterial) {
      if (installed.has(material) || opts?.swash === false) return;
      const previous = material.setupOutput;
      const key = material.customProgramCacheKey;
      const setup: NodeMaterial["setupOutput"] = function (this: NodeMaterial, builder, output) {
        const map = "map" in this ? (this.map as Texture) : undefined;
        return previous.call(this, builder, film(output as RGBA, map));
      };
      // Three's material observer discovers dynamic graphs through enumerable
      // node properties. A setupOutput override alone can freeze uniforms when
      // a stationary camera keeps drawing the same bank to the same target.
      Object.assign(material, { cozywaterShoreCycle: cycles });
      material.setupOutput = setup;
      material.customProgramCacheKey = () => `${key.call(material)}|cozywater-shore`;
      material.needsUpdate = true;
      installed.set(material, () => {
        Reflect.deleteProperty(material, "cozywaterShoreCycle");
        material.setupOutput = previous;
        material.customProgramCacheKey = key;
        material.needsUpdate = true;
      });
    },
    dispose() {
      for (const restore of installed.values()) restore();
      installed.clear();
    },
  };
}
