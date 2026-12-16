import {
  cameraPosition,
  Fn,
  If,
  mix,
  positionWorld,
  reflect,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import type { Node, NodeMaterial, Texture, TextureNode } from "three/webgpu";
import type { Simulation } from "../core/simulation.js";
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
) {
  const { bounds: b, host } = sim;
  const { cycles, rate, variation, runLength, foam } = bands;
  const opts = host.shore;
  const lace = opts?.foam !== false && opts?.swash !== false && opts?.swash?.lace !== false;
  const installed = new Map<NodeMaterial, () => void>();

  function film(input: RGBA, map?: Texture) {
    return Fn(() => {
      const result = input.toVar();
      const h = positionWorld.y.sub(host.level ?? 0);
      const eye = cameraPosition.sub(positionWorld);
      const fade = smoothstep(0.23, 0.46, h)
        .oneMinus()
        .mul(smoothstep(36, 84, eye.length()).oneMinus());
      If(h.greaterThan(-0.06).and(fade.greaterThan(0)).and(runLength.greaterThan(0)), () => {
        const p = positionWorld.xz;
        const st = p.sub(vec2(b.x0, b.z0)).div(vec2(b.sizeX, b.sizeZ));
        const outer = st.sub(0.5).abs();
        const bank = outer.x
          .max(outer.y)
          .greaterThan(0.5)
          .select(vec4(1, 0.5, 0.5, 0.5), shore.sample(st));
        const direction = bank.gb.mul(2).sub(1);
        const height = h.max(0);
        const dry = mix(
          height.mul(4),
          bank.r.mul(-32).add(4).max(0),
          smoothstep(0, 0.09, height).mul(0.52),
        );
        If(dry.lessThan(1.55), () => {
          const { wave, group, energy } = bands.groupAt(p, bank.a.mul(2).sub(1));
          const phase = wave.fract(),
            power = energy(group);
          const rip = ripple
            .sample(p.div(4.5).add(cycles.mul(vec2(0.16, -0.23))))
            .rg.mul(2)
            .sub(1);
          const fleck = foam.sample(p.div(2.8)).rg;
          const reach = runLength.mul(fleck.g.mul(0.24).add(0.89).add(fleck.r.mul(0.09)));
          const edge = reach
            .mul(power)
            .mul(smoothstep(0, 0.35, phase))
            .mul(smoothstep(0.35, 1, phase).oneMinus());
          const inside = edge.sub(dry),
            cover = smoothstep(-0.018, 0.018, inside);
          // Reconstruct the most recent crest, including the local period jitter.
          const age = phase.sub(0.35).fract();
          const delay = age.add(
            group.sub(rate.mul(age)).sin().sub(group.sin()).mul(variation).mul(0.2),
          );
          const peak = reach.mul(energy(group.sub(rate.mul(delay))));
          const damp = smoothstep(peak.sub(0.07), peak.add(0.085), dry)
            .oneMinus()
            .mul(smoothstep(0.08, 0.96, age).oneMinus());
          const view = eye.normalize();
          const gloss = view.y.saturate().oneMinus().pow(4);
          let sand = input.rgb.mul(damp.max(cover).mul(gloss.mul(-0.12).add(0.44)).oneMinus());
          const thick = smoothstep(0, 0.48, inside);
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
          const foot = smoothstep(0, 0.105, height).oneMinus();
          const sheet = mix(
            mix(sand, tint, mix(thick.mul(0.31).add(0.35), 0.91, foot)),
            sky,
            fresnel,
          );
          let color = mix(sand, sheet, cover);
          if (lace) {
            const bubbles = foam.sample(
              p.div(0.94).add(direction.mul(edge).mul(0.64)).add(rip.mul(0.013)),
            ).rg;
            const rim = smoothstep(
              0.012,
              fleck.g.mul(0.08).add(0.098),
              inside.sub(0.025).abs(),
            ).oneMinus();
            // The advancing bubbles follow the front. The residue stays fixed to the sand.
            const cells = foam.sample(p.div(0.55)).rg;
            const crust = smoothstep(
              0.018,
              0.13,
              peak.sub(dry).add(cells.g.sub(0.5).mul(0.09)).abs(),
            ).oneMinus();
            const residue = crust
              .mul(smoothstep(0.025, 0.12, age))
              .mul(smoothstep(0.16, 0.63, age).oneMinus());
            const front = smoothstep(
              0.87,
              1.08,
              bubbles.r
                .mul(0.6)
                .add(bubbles.g.mul(0.24))
                .add(rim.mul(fleck.g.mul(0.32).add(0.39).add(power.mul(0.12)))),
            );
            const trace = smoothstep(
              0.82,
              1.02,
              cells.r.mul(0.53).add(fleck.g.mul(0.24)).add(residue.mul(0.57)),
            );
            color = mix(color, light.mul(0.94), front.max(trace.mul(0.64)).mul(0.79));
          }
          result.assign(vec4(mix(input.rgb, color, fade), input.a));
        });
      });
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
