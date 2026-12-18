import * as T from "three";
import { Model } from "../props";

export const posts = [
  [5.55, -4.25],
  [5.25, -1.35],
  [4.53, 1.08],
];
// A light sand shelf at the ford runs down to a scoured trough under the wreck.
function shelf(x: number, z: number) {
  return Math.exp(-(((x + 1.15) / 2.15) ** 2 + ((z + 1.6) / 1.9) ** 2));
}
export function floor(x: number, z: number) {
  return (
    0.21 * T.MathUtils.smoothstep(z, 0, 4) -
    0.53 -
    0.06 * Math.sin(2 * x + z) -
    0.24 * shelf(x, z) -
    0.31 * Math.exp(-(((x - 2) / 2.3) ** 2 + ((z - 2.1) / 1.35) ** 2)) -
    1.52 * T.MathUtils.smoothstep(x - 0.32 * z, -3, 5)
  );
}
export function build(
  scene: T.Scene,
  detailed: boolean,
  options: { clouds: boolean; posts: number[][]; weathered?: boolean } = { clouds: true, posts },
  bed = floor,
  sandCover = shelf,
  approachLength = 0,
) {
  if (detailed && options.clouds) {
    // Only the planar camera sees the clouds. Project a broken cloud layer
    // onto the sky dome so its reflection follows the actual wave normals.
    const sky = new T.Mesh(
      new T.SphereGeometry(72, 32, 16),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        vertexShader: `varying vec3 ray;
          void main(){ray=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`,
        fragmentShader: `varying vec3 ray;
          float hash(vec2 p){
            vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
            q+=dot(q,q.yzx+33.33);
            return fract((q.x+q.y)*q.z);
          }
          float noise(vec2 p){
            vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
            return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                       mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
          }
          void main(){
            vec3 d=normalize(ray);
            vec2 p=d.xz/max(.1,d.y)*3.2;
            float cloud=noise(p)+.46*noise(p*2.3)+.21*noise(p*5.6)+.09*noise(p*13.);
            float light=smoothstep(.98,1.36,cloud)*(1.-smoothstep(.39,.6,d.y));
            gl_FragColor=vec4(mix(vec3(.088,.28,.54),vec3(1.6,1.75,1.9),light),1.);
          }`,
      }),
    );
    sky.layers.set(3);
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    scene.add(sky);
  }
  let seed = 125;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const terrain = new T.PlaneGeometry(36, 36, 120, 120).rotateX(-Math.PI / 2);
  const p = terrain.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, bed(p.getX(i), p.getZ(i)));
  terrain.computeVertexNormals();
  const tint = new T.BufferAttribute(new Float32Array(3 * p.count), 3);
  for (let i = 0; i < p.count; i++) {
    const c = new T.Color(0x97794c).lerp(
      new T.Color(0x28aaa0),
      T.MathUtils.smoothstep(sandCover(p.getX(i), p.getZ(i)), 0.12, 0.92),
    );
    tint.setXYZ(i, c.r, c.g, c.b);
  }
  terrain.setAttribute("color", tint);
  const sand = new T.Mesh(terrain, new T.MeshStandardMaterial({ vertexColors: true }));
  sand.receiveShadow = true;
  scene.add(sand);
  const stones = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, detailed ? 2 : 1),
    new T.MeshStandardMaterial(),
    8100 + Math.round(approachLength * 540),
  );
  // Deform a shared cobble before instancing. Random yaw breaks up the facets.
  if (detailed) {
    const v = stones.geometry.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const x = v.getX(i),
        y = v.getY(i),
        z = v.getZ(i);
      const bulge = 1 + 0.11 * Math.sin(4 * x + y) * Math.cos(3 * z - y);
      v.setXYZ(i, x * bulge, y * (1.12 - 0.19 * y * y), z * bulge);
    }
    stones.geometry.computeVertexNormals();
  }
  const o = new T.Object3D();
  for (let i = 0; i < stones.count; i++) {
    const x = rand() * 14 - 7,
      z = rand() * (13 + approachLength) - 8,
      r =
        (1 - 0.94 * T.MathUtils.smoothstep(sandCover(x, z), 0.12, 0.84)) *
        (0.034 + 0.103 * rand() ** 1.85 + (i % 23 === 0 ? 0.079 : 0)) *
        (1 + 0.49 * Math.sin(x * 3 + z) * Math.cos(4 * z));
    o.position.set(x, bed(x, z) + r * 0.1, z);
    o.scale.set(r * 1.25, r * (0.52 + rand() * 0.39), r);
    o.rotation.set(rand() * 0.36, rand() * 6, rand() * 0.3);
    o.updateMatrix();
    stones.setMatrixAt(i, o.matrix);
    stones.setColorAt(
      i,
      new T.Color(
        [0xd8bf8d, 0x9f7652, 0x736656, 0x948e80, 0xbda577, 0x637072, 0x848146][i % 7],
      ).multiplyScalar(0.33 + rand() * 0.64),
    );
  }
  stones.receiveShadow = stones.castShadow = true;
  scene.add(stones);
  const m = new Model();
  for (const [x, z] of options.posts) {
    m.part(new T.CylinderGeometry(0.218, 0.26, 4, 18), 0x483723, x, -1, z);
    for (let i = 0; i < 26; i++) {
      const a = (i * Math.PI) / 13;
      m.part(
        new T.BoxGeometry(0.049, 3 + rand() * 0.11, 0.039).rotateY(a),
        [0x8d8675, 0xb6a78e, 0x71675c, 0xa58762][i % 4],
        x + 0.216 * Math.sin(a),
        -0.51,
        z + 0.216 * Math.cos(a),
      );
      m.part(
        new T.IcosahedronGeometry(0.065, 0).scale(1, 1 + rand() * 5, 1),
        i % 2 ? 0x555716 : 0x27361d,
        x + 0.23 * Math.sin(a),
        0.05 + rand() * 0.31,
        z + 0.23 * Math.cos(a),
      );
      if (options.weathered) {
        // Clumps follow the damp grain. Vary the cap by piling without
        // advancing the shared random sequence for the rest of the shore.
        const patch = Math.sin(2 * a + x + z) + 0.46 * Math.cos(5 * a - z);
        if (patch < 0) continue;
        const lip = 0.32 + patch * 0.31;
        for (const top of [false, true]) {
          const r = top ? 0.252 : 0.244;
          m.part(
            new T.IcosahedronGeometry(0.064, 1).scale(0.75, top ? 1 : 5 * lip, 0.83),
            top ? (i % 3 ? 0x91a344 : 0xb6b953) : 0x576926,
            x + r * Math.sin(a),
            top ? lip : lip * 0.7,
            z + r * Math.cos(a),
          );
        }
      }
    }
    for (let i = 6; i > 0; i--)
      m.part(
        new T.CylinderGeometry(i * 0.036, i * 0.036, 0.01, 22),
        i % 2 ? 0xb58a5e : 0xc9a275,
        x,
        1.008 - i * 0.001,
        z,
      );
  }
  for (let i = 0; i < 9; i++)
    m.part(
      new T.BoxGeometry(2, 0.125, 0.19),
      i % 2 ? 0xaf8761 : 0xbf9465,
      6.4,
      0.49,
      -1.3 + i * 0.2,
    );
  // Curved strakes with gaps between boards, ribs and two thwarts.
  const hull = new Model();
  const width = (t: number) => 0.79 * Math.sin(t * 2.52);
  for (let i = 0; i < 16; i++) {
    const t = i / 16,
      x = (t - 0.5) * 4;
    for (const s of [-1, 1]) {
      const w = width(t),
        next = width(t + 1 / 16);
      for (let j = 0; j < 5; j++) {
        const f = 0.73 + j * 0.067;
        hull.part(
          new T.BoxGeometry(Math.hypot(0.25, (next - w) * f) + 0.018, 0.099, 0.103).rotateY(
            -s * Math.atan((next - w) * 4 * f),
          ),
          [0x543821, 0x523823, 0x6c4927, 0x523922, 0x755735][j],
          x + 0.125,
          j * 0.091,
          s * (w + next) * 0.5 * f,
        );
      }
      if (i % 2 === 0)
        hull.part(
          new T.BoxGeometry(0.091, 0.46, 0.085).rotateX(s * 0.32),
          0x966732,
          x,
          0.21,
          s * w * 0.75,
        );
    }
    hull.part(
      new T.BoxGeometry(0.258, 0.065, Math.max(0.04, Math.max(width(t), width(t + 1 / 16)) * 1.51)),
      0x342113,
      x + 0.125,
      0,
      0,
    );
    if (detailed && i > 1 && i % 2 === 0) {
      // The ribs continue across the flooded floor under the thwarts.
      hull.part(new T.BoxGeometry(0.086, 0.075, width(t) * 1.36), 0x603e20, x, 0.112, 0);
    }
    if (i === 6 || i === 12)
      hull.part(new T.BoxGeometry(0.24, 0.057, width(t) * 1.91), 0x684625, x, 0.36, 0);
  }
  hull.part(new T.BoxGeometry(0.075, 0.48, 0.82), 0x684229, 2, 0.22, 0);
  // Longitudinal planking and raised keel inside the sunken hull.
  for (let j = -3; j <= 3; j++) {
    const start = Math.asin(((Math.abs(j) + 0.5) * 0.121) / 0.49) / 2.52;
    const length = 4 * (1 - start);
    hull.part(
      new T.BoxGeometry(length, 0.048, 0.114),
      j % 2 ? 0x49301e : 0x392619,
      2 - length / 2,
      0.054,
      j * 0.121,
    );
  }
  hull.part(new T.BoxGeometry(3.75, 0.084, 0.085), 0x604122, 0.12, 0.11, 0);
  const wreck = hull.mesh();
  wreck.rotation.order = "YXZ";
  wreck.rotation.y = -0.56;
  wreck.rotation.z = -0.068;
  wreck.position.set(1.56, -0.98, 1.99);
  wreck.castShadow = wreck.receiveShadow = true;
  scene.add(wreck);
  for (let i = 0; i < 64; i++) {
    const z = rand() * 14 - 9,
      x = -6.38 - 0.29 * z + rand() * 1.1 + 2.65 * T.MathUtils.smoothstep(z, 1, 4),
      r = 0.24 + rand() ** 2 * 1.14;
    m.part(
      new T.DodecahedronGeometry(r, i % 2)
        .rotateY(i)
        .rotateZ(i * 1.6)
        .scale(1, 0.78, 1),
      i % 2 ? 0xb4a181 : 0x807768,
      x,
      -0.16,
      z,
    );
    for (let j = 0; j < 105; j++) {
      m.part(
        new T.OctahedronGeometry(0.083)
          .scale(0.63, 0.18, 1.36)
          .rotateX(rand() * 2)
          .rotateY(rand() * 6),
        [0x82912a, 0x485c13, 0xb3b330, 0x31451b][j % 4],
        x - 1.2 + rand() * 1.4,
        r * 0.56 + rand() * 0.4,
        z + rand(),
      );
    }
  }
  // Carry the bank behind the near rocks and frame the lower left corner.
  for (let i = 0; i < 85; i++) {
    const z = rand() * 14 - 9;
    m.part(
      new T.DodecahedronGeometry(0.45 + rand() * 0.65, 0).rotateY(i),
      0x535036,
      -6.74 - 0.29 * z + rand() * 0.6,
      -0.19,
      z,
    );
  }
  for (let i = 0; i < 900; i++) {
    const x = rand() * 2.5 - 5.4,
      z = 3.75 + rand() * 1.4;
    m.part(
      new T.OctahedronGeometry(0.118)
        .scale(0.68, 0.16, 1.22)
        .rotateX(rand() * 1.4)
        .rotateY(6 * rand()),
      [0x79872a, 0x555719, 0xdac74a][i % 3],
      x,
      0.55 + rand() * 0.62,
      z,
    );
  }
  // Continue the bluff beyond the visible waterline.
  for (let i = 0; i < 36; i++) {
    const x = -9 + rand() * 4.7,
      z = -8 + rand() * 6;
    m.part(new T.DodecahedronGeometry(0.8 + rand() * 0.56, 0).rotateY(i), 0x71684b, x, -0.08, z);
    for (let j = 0; j < 42; j++)
      m.part(
        new T.OctahedronGeometry(0.108).scale(1, 0.2, 1.3).rotateX(rand()).rotateY(j),
        [0x7d961c, 0x3f6015, 0xd6c439][j % 3],
        x + rand() - 0.5,
        0.84 + rand() * 0.57,
        z + rand() - 0.5,
      );
  }
  const mesh = m.mesh();
  mesh.layers.enable(3);
  mesh.castShadow = mesh.receiveShadow = true;
  // Mottle the surfaces in local coordinates. Stretch grain along the pilings.
  for (const part of [mesh, stones, wreck, sand]) {
    part.material.onBeforeCompile = (shader) => {
      shader.vertexShader =
        "varying vec3 localPos;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nlocalPos=position;",
        );
      shader.uniforms.pebble = { value: part === stones };
      shader.uniforms.timber = { value: part === wreck };
      shader.uniforms.bank = { value: part === mesh };
      shader.fragmentShader =
        "uniform bool bank, pebble, timber; varying vec3 localPos;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        vec3 p=localPos;
        if(bank && p.x>4.) {
          diffuseColor.rgb*=mix(.038,1.,smoothstep(.03,.54,p.y+.04*sin(42.*p.x)));
          p.y*=.1;
        }
        if(bank && p.x< -2.7) diffuseColor.rgb*=mix(.21,1.,smoothstep(-.04,.53,p.y));

        if(pebble){
          float fleck=sin(6.*p.x+sin(9.*p.z))+cos(8.*p.y-5.*p.z);
          diffuseColor.rgb*=mix(.16,1.18,smoothstep(-.35,.92,p.y));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.085,.115,.024),smoothstep(1.35,2.,fleck)*smoothstep(.2,.7,p.y));
          p*=.13;
        }
        if(timber){
          float grainLine=sin(155.*p.z+76.*p.y+sin(4.*p.x));
          float algae=smoothstep(.52,1.65,sin(15.*p.x+sin(p.z*31.))+cos(p.z*26.+p.y*11.));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.16,.034),algae)*(.54+.16*grainLine);
          // Dark seams and algae at the upper lip of the wreck.
          float lip=smoothstep(.32,.42,p.y);
          diffuseColor.rgb*=.65+lip*.72+.34*smoothstep(.09,.14,p.y);
          p.x*=.12;
        }
        float grain=sin(p.x*82.+sin(p.z*45.))*cos(p.y*65.+p.z*81.);
        grain*=1.-smoothstep(.01,.06,length(fwidth(p)));
        float speck=sin(dot(p,vec3(19.,31.,25.))+sin(p.z*32.));
        diffuseColor.rgb*=.89+.21*grain+.12*speck;
      `,
        );
    };
  }
  scene.add(mesh);
  return { mesh, stones, wreck };
}

export function addCape(m: Model, position: number[]) {
  const [x, z] = position;
  for (const s of [-1, 1]) {
    m.part(
      new T.CylinderGeometry(0.119, 0.083, 0.55, 9).rotateZ(0.33 * s),
      0x337480,
      x + s * 0.27,
      0.77,
      z,
    );
    m.part(new T.SphereGeometry(0.073, 8, 6), 0xb87449, x + s * 0.36, 0.475, z);
  }
  // The wider hem flares behind the traveller. Folds taper into the collar.
  const coat = new T.CylinderGeometry(0.19, 0.39, 0.91, 48, 10, true);
  const v = coat.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const t = 0.5 - v.getY(i) / 0.91,
      angle = Math.atan2(v.getX(i), v.getZ(i));
    const fold = 1 + t * (0.09 * Math.sin(9 * angle + t) + 0.06 * Math.sin(5 * angle));
    v.setXYZ(
      i,
      v.getX(i) * fold - 0.18 * t * t,
      v.getY(i) + 0.05 * Math.cos(angle * 3) * t * t,
      v.getZ(i) * fold * 0.87 + 0.27 * t * t,
    );
  }
  coat.computeVertexNormals();
  m.part(coat, 0x246172, x, 0.68, z);
  m.part(new T.IcosahedronGeometry(0.212, 2).scale(0.86, 1.18, 1), 0x205867, x, 1.21, z - 0.08);
}
