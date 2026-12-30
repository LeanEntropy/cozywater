import {
  cameraFar,
  cameraNear,
  cameraProjectionMatrix,
  cameraViewMatrix,
  exp,
  mix,
  positionView,
  positionWorld,
  refract,
  screenSize,
  screenUV,
  smoothstep,
  vec2,
  vec3,
  vec4,
  viewportDepthTexture,
  viewportTexture,
} from "three/tsl";
import type { Node } from "three/webgpu";

// Both the mapped bed and opaque geometry use this one optical path.
export function visibilityAt(metres: Node<"float">, cosT: Node<"float">, absorb: Node<"float">) {
  const path = metres.mul(cosT.max(0.05).reciprocal().add(1));
  return exp(absorb.mul(path).negate()).mul(smoothstep(0.65, 1.5, metres).oneMinus());
}

// How much of the water colour is missing over the shallow edge, where neither the painted bed nor
// the short water column fills it. WebGL2 twin: 1 - `a` in webgl2/waterMaterial.ts and bed.ts.
// A variable, because keeping the inputs alive until the end of the shader costs more.
export function shallowGap(
  through: Node<"float">,
  mirror: Node<"float">,
  bed: Node<"float">,
  dist: Node<"float">,
) {
  return through
    .mul(mirror.oneMinus())
    .mul(bed.oneMinus())
    .mul(smoothstep(1, 2, dist))
    .toVar();
}

// Copy the current linear colour and depth just before the water draw.
// Camera space is right handed. Screen UV grows down on WebGPU.
export function opaqueHit(
  depth: Node<"float">,
  view: Node<"vec3">,
  normal: Node<"vec3">,
  distance: Node<"float">,
  refraction: number,
  bentRay = false,
  spectral = false,
) {
  const z = positionView.z.negate();
  const vertical = view.y.max(0.01).mul(distance).div(z);
  const sceneDepth = viewportDepthTexture(screenUV);
  const gapAt = (d: Node<"float">) =>
    cameraNear
      .mul(cameraFar)
      .div(mix(cameraFar, cameraNear, d))
      .sub(z);
  const opaqueGap = gapAt(sceneDepth.r);
  const gap = opaqueGap.mul(vertical);
  const valid = gap.greaterThanEqual(-0.003).and(gap.lessThan(depth.min(spectral ? 2.5 : 1.5)));
  const tilt = cameraViewMatrix.mul(vec4(normal.x, 0, normal.z, 0)).xy.mul(vec2(1, -1));
  const shift = tilt.mul(refraction).mul(screenSize.y).mul(gap.max(0)).div(z).clamp(-5, 5).round();
  let offset = screenUV
    .add(shift.div(screenSize))
    .clamp(vec2(0.5).div(screenSize), vec2(0.5).div(screenSize).oneMinus());
  let factor = vertical;
  if (bentRay) {
    // Project the ray to the receiver plane and reject silhouette crossings below.
    const ray = (n: Node<"vec3">) => {
      const r = refract(view.negate(), n, 0.75);
      return r.div(r.y.negate().max(0.2));
    };
    const r = ray(normal);
    const delta = r
      .add(view.div(view.y.max(0.2)))
      .mul(0.055)
      .add(r.sub(ray(vec3(0, 1, 0))).mul(1.65));
    const point = positionWorld.add(delta.sub(view.div(view.y.max(0.01))).mul(gap));
    const clip = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(point, 1));
    const uv = clip.xy.div(clip.w.max(0.001)).mul(vec2(0.5, -0.5)).add(0.5);
    const inside = uv.sub(0.5).abs().lessThan(0.5).all();
    offset = inside.select(uv, screenUV);
    factor = inside.select(distance.mul(view.y).add(gap).div(clip.w.max(0.001)), vertical);
  }
  const dz = gapAt(sceneDepth.sample(offset).r);
  const bent = bentRay ? dz.add(z).mul(factor).sub(z.mul(vertical)) : dz.mul(vertical);
  const useOffset = bent
    .greaterThanEqual(0)
    .and(bent.lessThan(depth))
    .and(bent.sub(gap).abs().lessThan(0.25));
  const hitGap = useOffset.select(bent, gap);
  const weight = smoothstep(0, 0.08, depth.sub(hitGap))
    .mul(smoothstep(45, 60, distance).oneMinus())
    .mul(valid.select(1, 0));
  const hit = mix(depth, hitGap.max(0), weight);
  const color = viewportTexture(useOffset.select(offset, screenUV)).rgb;
  return { color, hit, weight, opaqueGap, below: gap };
}
