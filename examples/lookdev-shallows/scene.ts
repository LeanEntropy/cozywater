import * as T from "three";
import { Model } from "../props";

export const posts = [
  [5.55, -4.25],
  [5.25, -1.35],
  [4.53, 1.08],
];
export const walker = [-1.42, -1.44];
export function floor(x: number, z: number) {
  return (
    0.21 * T.MathUtils.smoothstep(z, 0, 4) -
    0.53 -
    0.06 * Math.sin(2 * x + z) -
    1.32 * T.MathUtils.smoothstep(x - 0.32 * z, -3, 5)
  );
}
export function build(scene: T.Scene) {
  let seed = 125;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const terrain = new T.PlaneGeometry(36, 36, 120, 120).rotateX(-Math.PI / 2);
  const p = terrain.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, floor(p.getX(i), p.getZ(i)));
  terrain.computeVertexNormals();
  const sand = new T.Mesh(terrain, new T.MeshStandardMaterial({ color: 0x91754b }));
  sand.receiveShadow = true;
  scene.add(sand);
  const stones = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshStandardMaterial(),
    6900,
  );
  const o = new T.Object3D();
  for (let i = 0; i < stones.count; i++) {
    const x = rand() * 14 - 7,
      z = rand() * 13 - 8,
      r = 0.029 + 0.099 * rand() ** 1.7 + (i % 32 === 0 ? 0.126 : 0);
    o.position.set(x, floor(x, z) + 0.018, z);
    o.scale.set(r * 1.25, r * (0.31 + rand() * 0.35), r);
    o.rotation.set(rand() * 0.36, rand() * 6, rand() * 0.3);
    o.updateMatrix();
    stones.setMatrixAt(i, o.matrix);
    stones.setColorAt(
      i,
      new T.Color().setHSL(0.065 + rand() * 0.08, rand() * 0.26, 0.018 + rand() ** 2 * 0.235),
    );
  }
  stones.receiveShadow = stones.castShadow = true;
  scene.add(stones);
  const m = new Model();
  for (const [x, z] of posts) {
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
  const width = (t: number) => 0.69 * Math.sin(t * 2.52);
  for (let i = 0; i < 16; i++) {
    const t = i / 16,
      x = (t - 0.5) * 4;
    for (const s of [-1, 1]) {
      const w = width(t),
        next = width(t + 1 / 16);
      for (let j = 0; j < 5; j++) {
        const f = 0.73 + j * 0.067;
        hull.part(
          new T.BoxGeometry(Math.hypot(0.25, (next - w) * f) + 0.018, 0.091, 0.086).rotateY(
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
          new T.BoxGeometry(0.07, 0.46, 0.07).rotateX(s * 0.32),
          0x684327,
          x,
          0.21,
          s * w * 0.78,
        );
    }
    hull.part(
      new T.BoxGeometry(0.235, 0.045, Math.max(0.04, width(t + 0.03) * 1.5)),
      0x281e14,
      x + 0.125,
      0,
      0,
    );
    if (i === 6 || i === 12)
      hull.part(new T.BoxGeometry(0.24, 0.057, width(t) * 1.91), 0x564028, x, 0.36, 0);
  }
  hull.part(new T.BoxGeometry(0.075, 0.48, 0.82), 0x684229, 2, 0.22, 0);
  const wreck = hull.mesh();
  wreck.rotation.order = "YXZ";
  wreck.rotation.y = -0.56;
  wreck.rotation.z = -0.16;
  wreck.position.set(1.57, -1.01, 1.69);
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
  const [x, z] = walker;
  for (const s of [-1, 1]) {
    m.part(
      new T.CylinderGeometry(0.108, 0.076, 1.19, 9).rotateX(0.22 * s),
      0x433431,
      x + s * 0.108,
      -0.1,
      z,
    );
    m.part(
      new T.CylinderGeometry(0.119, 0.083, 0.55, 9).rotateZ(0.33 * s),
      0x337480,
      x + s * 0.27,
      0.77,
      z,
    );
    m.part(new T.SphereGeometry(0.073, 8, 6), 0xb87449, x + s * 0.36, 0.475, z);
  }
  // The wider hem trails behind the stride. Folds taper into the collar.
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
      shader.uniforms.bank = { value: part === mesh };
      shader.fragmentShader =
        "uniform bool bank; varying vec3 localPos;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        vec3 p=localPos;
        if(bank && p.x>4.) {
          diffuseColor.rgb*=mix(.064,1.,smoothstep(.03,.38,p.y+.04*sin(42.*p.x)));
          p.y*=.1;
        }
        if(bank && p.x< -2.7) diffuseColor.rgb*=mix(.21,1.,smoothstep(-.04,.53,p.y));

        float grain=sin(p.x*82.+sin(p.z*45.))*cos(p.y*65.+p.z*81.);
        grain*=1.-smoothstep(.01,.06,length(fwidth(p)));
        float speck=sin(dot(p,vec3(19.,31.,25.))+sin(p.z*32.));
        diffuseColor.rgb*=.89+.21*grain+.12*speck;
      `,
        );
    };
  }
  scene.add(mesh);
}
