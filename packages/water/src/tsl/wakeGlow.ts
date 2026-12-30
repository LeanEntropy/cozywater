import { If, smoothstep, vec3 } from "three/tsl";
import type { Node, TextureNode } from "three/webgpu";

/** Light of a glowing wake with sparks in it. Without a glow colour it samples nothing. */
export function wakeGlow(
  p: Node<"vec2">,
  clock: Node<"float">,
  glow: Node<"vec3">,
  wake: Node<"float">,
  ripple: TextureNode,
) {
  const light = vec3(0).toVar();
  If(glow.r.max(glow.g).max(glow.b).greaterThan(0), () => {
    const sparks = ripple
      .sample(p.div(1.3).add(clock.mul(0.05)))
      .a.mul(0.55)
      .add(ripple.sample(p.div(0.47).sub(clock.mul(0.03))).b.mul(0.45));
    light.assign(glow.mul(wake.min(1)).mul(smoothstep(0.42, 0.8, sparks).mul(0.4).add(0.03)));
  });
  return light;
}
