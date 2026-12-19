import * as T from "three";

// Carpet grass ported from CozyRaft's meadow (its approved carpet look): short
// blades that take the colour of the ground they grow from, large soft colour
// blotches, a carpet normal and an even height. Tufts are instanced per cell.
// With distance a stable rank thins them, the survivors widen to keep the cover
// closed, and each tuft shrinks away before its cell stops drawing it.
export const carpetGrass = {
  halfWidth: 0.0265,
  height: 1.2,
  lean: 1.1,
  droop: 0.3,
  rootColor: [0.84, 0.88, 0.82],
  tipColor: [1.32, 1.3, 1.05],
  rootSpread: 0.19,
  // Macro blotches shared by the ground colour and the blades (linear RGB).
  blotchDark: [0.1, 0.24, 0.03],
  blotchLight: [0.3, 0.44, 0.06],
  blotchScale: 7,
} as const;

/** What a tier spends on grass: tufts per square metre, blades per tuft and
 * the distances over which the tufts thin from full cover to none. */
export interface GrassDetail {
  tufts: number;
  blades: number;
  near: number;
  far: number;
}

const smooth = T.MathUtils.smoothstep;
/** 0 in the dark patches of the sward, 1 in the light ones. */
export function blotch(x: number, z: number) {
  const k = 1 / carpetGrass.blotchScale;
  const v =
    Math.sin(x * k + Math.sin(z * k * 0.7) * 1.3) +
    Math.cos(z * k * 1.13 - x * k * 0.41) +
    0.5 * Math.sin((x * 0.83 + z * 1.27) * k * 2.1);
  return smooth(v, -1.1, 1.3);
}
/** The sward colour at a point, linear RGB. */
export function sward(x: number, z: number, out: T.Color) {
  const b = blotch(x, z);
  const [d0, d1, d2] = carpetGrass.blotchDark;
  const [l0, l1, l2] = carpetGrass.blotchLight;
  return out.setRGB(
    d0 + (l0 - d0) * b,
    d1 + (l1 - d1) * b,
    d2 + (l2 - d2) * b,
    T.LinearSRGBColorSpace,
  );
}

/** Per tuft: x, y, z, size, r, g, b, rank, and the ground normal. */
export const TUFT = 11;

// Indexed ribbons fanned out from one root. Colour carries the height along
// the blade and the sideways offset that widens it with distance.
function template(blades: number) {
  const pos: number[] = [],
    data: number[] = [],
    up: number[] = [],
    index: number[] = [];
  const { halfWidth, rootSpread, lean, droop, height } = carpetGrass;
  for (let i = 0; i < blades; i++) {
    const a = i * 2.4,
      x = Math.cos(a),
      z = Math.sin(a),
      r = rootSpread * Math.sqrt(i / blades);
    const h = (0.246 + 0.059 * Math.sin(i * 37) - 0.42 * r) * height;
    const reach = (0.052 + r * 0.73) * lean;
    const start = pos.length / 3;
    for (const t of [0, 0.6, 1])
      for (const side of t === 1 ? [0] : [-1, 1]) {
        const arc = t * Math.max(t, 0.5);
        const w = side * halfWidth * Math.sqrt(1 - t * t);
        const lift = t * (1 + droop * (1 - t));
        pos.push(
          x * (r + arc * reach) - z * w,
          -0.032 + (h + 0.032) * lift,
          z * (r + arc * reach) + x * w,
        );
        data.push(t, -z * w, x * w);
        up.push(0, 1, 0);
      }
    for (let j = start; j < start + 3; j++) index.push(j, j + 1, j + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(data, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(up, 3));
  g.setIndex(index);
  return g;
}

// The same breeze in both shading languages: travelling gusts down the wind
// with a little flutter across it, all scaled by the wind on the water.
const glsl = /* glsl */ `
attribute vec4 root, shade;
attribute vec3 ground;
uniform float grassTime, grassForce, grassNear, grassFar;
uniform vec2 grassWind;
float gustAt(vec2 p) {
  vec2 across = vec2(-grassWind.y, grassWind.x);
  float wave = sin(dot(p, grassWind) * .21 - grassTime * 1.7 + 1.6 * sin(dot(p, across) * .13 + grassTime * .31));
  return smoothstep(-.3, .9, wave);
}
`;

export async function meadow(
  scene: T.Scene,
  tufts: Float32Array,
  detail: GrassDetail,
  eye: T.Vector3,
  gpu: boolean,
) {
  const shape = template(detail.blades);
  const uniforms = {
    grassTime: { value: 0 },
    grassForce: { value: 0 },
    grassNear: { value: detail.near },
    grassFar: { value: detail.far },
    grassWind: { value: new T.Vector2(1, 0) },
  };
  const [r0, r1, r2] = carpetGrass.rootColor;
  const [t0, t1, t2] = carpetGrass.tipColor;
  let material: T.Material;
  let sync = () => {};
  if (gpu) {
    const { MeshLambertNodeMaterial } = await import("three/webgpu");
    const L = await import("three/tsl");
    const time = L.uniform(0),
      force = L.uniform(0),
      near = L.uniform(detail.near),
      far = L.uniform(detail.far),
      wind = L.uniform(new T.Vector2(1, 0));
    sync = () => {
      time.value = uniforms.grassTime.value;
      force.value = uniforms.grassForce.value;
      wind.value.copy(uniforms.grassWind.value);
    };
    const root = L.attribute<"vec4">("root", "vec4"),
      shade = L.attribute<"vec4">("shade", "vec4"),
      ground = L.attribute<"vec3">("ground", "vec3"),
      data = L.attribute<"vec3">("color", "vec3");
    const p = L.positionGeometry;
    const t = data.x;
    const d = root.xz.sub(L.cameraPosition.xz).length();
    const keep = near.add(far.sub(near).mul(shade.w.oneMinus()));
    const fade = L.smoothstep(keep.sub(4), keep, d).oneMinus();
    const spread = L.smoothstep(near.mul(0.5), far, d);
    const a = shade.w.mul(89);
    const c = L.cos(a),
      s = L.sin(a);
    const flat = p.xz.add(data.yz.mul(spread.mul(1.18)));
    const spun = L.vec2(c.mul(flat.x).sub(s.mul(flat.y)), s.mul(flat.x).add(c.mul(flat.y)));
    const across = L.vec2(wind.y.negate(), wind.x);
    const wave = L.sin(
      root.xz
        .dot(wind)
        .mul(0.21)
        .sub(time.mul(1.7))
        .add(L.sin(root.xz.dot(across).mul(0.13).add(time.mul(0.31))).mul(1.6)),
    );
    const gust = L.smoothstep(-0.3, 0.9, wave);
    const sway = wind
      .mul(gust.mul(0.75).add(0.25))
      .add(across.mul(L.sin(a.add(time.mul(2.3))).mul(0.25)))
      .mul(force.mul(t).mul(t).mul(0.3));
    const node = new MeshLambertNodeMaterial({ side: T.DoubleSide });
    node.positionNode = root.xyz.add(
      L.vec3(spun.x.add(sway.x), p.y, spun.y.add(sway.y)).mul(root.w.mul(fade)),
    );
    const tint = shade.xyz
      .mul(L.mix(L.vec3(r0, r1, r2), L.vec3(t0, t1, t2), L.smoothstep(0, 1, t)))
      .mul(gust.mul(t).mul(0.12).add(0.97));
    node.colorNode = L.vec4(L.varying(tint), 1);
    // The carpet normal: every blade lights like the ground it stands on, on both faces.
    node.normalNode = L.cameraViewMatrix.mul(L.vec4(ground, 0)).xyz.normalize();
    material = node;
  } else {
    const lambert = new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true });
    lambert.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = (glsl + shader.vertexShader)
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = ground;")
        .replace(
          "#include <begin_vertex>",
          /* glsl */ `
          float t = color.x;
          float d = length(root.xz - cameraPosition.xz);
          float keep = grassNear + (grassFar - grassNear) * (1. - shade.w);
          float fade = 1. - smoothstep(keep - 4., keep, d);
          float spread = smoothstep(grassNear * .5, grassFar, d);
          float a = shade.w * 89.;
          vec2 fan = position.xz + color.yz * spread * 1.18;
          vec2 spun = mat2(cos(a), sin(a), -sin(a), cos(a)) * fan;
          vec2 across = vec2(-grassWind.y, grassWind.x);
          float gust = gustAt(root.xz);
          vec2 sway = (grassWind * (.25 + .75 * gust) + across * .25 * sin(a + grassTime * 2.3)) * grassForce * t * t * .3;
          vec3 transformed = root.xyz + vec3(spun.x + sway.x, position.y, spun.y + sway.y) * root.w * fade;
          vColor.rgb = shade.rgb * mix(vec3(${r0}, ${r1}, ${r2}), vec3(${t0}, ${t1}, ${t2}), smoothstep(0., 1., t)) * (.97 + .12 * gust * t);
          `,
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;",
      );
    };
    material = lambert;
  }

  // Cells sort their tufts by rank, so thinning is a shorter instance count.
  const SIZE = 12;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < tufts.length; i += TUFT) {
    const key = `${Math.floor(tufts[i] / SIZE)},${Math.floor(tufts[i + 2] / SIZE)}`;
    const group = groups.get(key) ?? [];
    group.push(i);
    groups.set(key, group);
  }
  const cells: {
    mesh: T.Mesh;
    geometry: T.InstancedBufferGeometry;
    box: T.Box2;
    ranks: Float32Array;
  }[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => tufts[a + 7] - tufts[b + 7]);
    const n = group.length;
    const root = new Float32Array(n * 4),
      shade = new Float32Array(n * 4),
      ground = new Float32Array(n * 3),
      ranks = new Float32Array(n);
    const bounds = new T.Box3();
    const point = new T.Vector3();
    const box = new T.Box2();
    group.forEach((at, i) => {
      root.set(tufts.subarray(at, at + 4), i * 4);
      shade.set(tufts.subarray(at + 4, at + 8), i * 4);
      ground.set(tufts.subarray(at + 8, at + 11), i * 3);
      ranks[i] = tufts[at + 7];
      bounds.expandByPoint(point.set(tufts[at], tufts[at + 1], tufts[at + 2]));
      box.expandByPoint(new T.Vector2(tufts[at], tufts[at + 2]));
    });
    const geometry = new T.InstancedBufferGeometry();
    for (const name of ["position", "color", "normal"])
      geometry.setAttribute(name, shape.getAttribute(name));
    geometry.setIndex(shape.index);
    geometry.setAttribute("root", new T.InstancedBufferAttribute(root, 4));
    geometry.setAttribute("shade", new T.InstancedBufferAttribute(shade, 4));
    geometry.setAttribute("ground", new T.InstancedBufferAttribute(ground, 3));
    bounds.expandByScalar(0.6);
    geometry.boundingBox = bounds;
    geometry.boundingSphere = bounds.getBoundingSphere(new T.Sphere());
    geometry.instanceCount = 0;
    const mesh = new T.Mesh(geometry, material);
    mesh.name = "grass";
    mesh.receiveShadow = true;
    mesh.visible = false;
    scene.add(mesh);
    cells.push({ mesh, geometry, box, ranks });
  }
  const at = new T.Vector2();
  return (time: number, wind: number, dirDeg: number) => {
    const angle = T.MathUtils.degToRad(dirDeg);
    uniforms.grassTime.value = time;
    uniforms.grassForce.value = 0.05 + 0.9 * wind;
    uniforms.grassWind.value.set(Math.cos(angle), Math.sin(angle));
    sync();
    for (const { mesh, geometry, box, ranks } of cells) {
      const d = box.distanceToPoint(at.set(eye.x, eye.z));
      // A tuft of rank r stands until near + (far - near) * (1 - r).
      const top = 1 - (d - detail.near) / (detail.far - detail.near);
      let lo = 0,
        hi = ranks.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (ranks[mid] < top) lo = mid + 1;
        else hi = mid;
      }
      geometry.instanceCount = lo;
      mesh.visible = lo > 0;
    }
  };
}
