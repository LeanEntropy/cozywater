import * as T from "three";
import { Model } from "../../../props";

// A small spit beyond the fifth post separates the duck from the lamp
// in the offshore view. The sand, water bake and duck route share this bend.
export const edge = (z: number) =>
  0.44 * Math.sin(0.4 * z) +
  0.22 * Math.sin(0.93 * z) +
  2.3 * T.MathUtils.smoothstep(-z, 26.5, 30.5);
// The inland plateau drops away into the spit so the last lantern
// reads against the horizon even when the camera is offshore.
function bluff(z: number) {
  return (2.25 + 0.31 * Math.cos(z * 0.44)) * (1 - T.MathUtils.smoothstep(-z, 17, 33));
}
// A sandy beach profile below the waterline: the wet swash slope runs on at
// about 1:20, eases to 1:30 over a low bar where the surf breaks, and only
// drops to deep water beyond 25 metres. The water bakes the same function,
// so shoaling, breaking and the bed colour follow this slope.
function seabed(s: number, z: number) {
  const wet = Math.max(0, s - 0.7);
  const far = (wet * wet) / (wet + 2);
  const bar = 13 + 1.5 * Math.sin(0.13 * z);
  return (
    0.031 * s -
    0.019 * far +
    0.085 * ((far + 1) ** (2 / 3) - 1) -
    0.09 * Math.exp(-(((s - bar) / 2.6) ** 2)) +
    0.05 * Math.exp(-(((s - bar + 4.5) / 2.4) ** 2)) +
    2.2 * T.MathUtils.smoothstep(s, 25, 46)
  );
}
export function height(x: number, z: number) {
  const d = edge(z) - x;
  if (d < 0) return -seabed(-d, z);
  // Ease from the wet shelf to the walking slope over 1.6 metres.
  // Matching the derivative at both ends avoids a hard line at grazing sun.
  const rise = T.MathUtils.clamp(d - 0.2, 0, 1.6);
  return (
    Math.min(d, 6) * 0.031 +
    ((rise * rise) / 3.2 + Math.max(0, Math.min(d, 6) - 1.8)) * 0.065 +
    Math.min(1, Math.max(0, d - 6) / 9) * bluff(z)
  );
}

// Continuous bedding across separate pieces of the same headland. Repeated
// vertices on adjacent triangles must get exactly the same displacement.
export function weatherStone(geometry: T.BufferGeometry) {
  const { position, color, normal } = geometry.attributes;
  const smooth = normal.clone();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const layer = y + 0.12 * z + 0.07 * Math.sin(x * 1.7 + z);
    const seam = Math.max(0, Math.cos(layer * 7)) ** 6;
    const split = Math.sin(x * 4 - z * 3 + y * 0.7);
    const scale = T.MathUtils.smoothstep(y, 0.45, 1.8);
    position.setX(i, x + scale * (0.14 * split - 0.22 * seam));
    position.setY(i, y + scale * 0.08 * Math.sin(layer * 7));
    const value = (0.74 + 0.12 * split - 0.21 * seam) * (0.74 + 0.26 * scale);
    color.setXYZ(i, color.getX(i) * value, color.getY(i) * value, color.getZ(i) * value);
  }
  geometry.computeVertexNormals();
  const n = new T.Vector3(),
    old = new T.Vector3();
  for (let i = 0; i < normal.count; i++) {
    n.fromBufferAttribute(normal, i).lerp(old.fromBufferAttribute(smooth, i), 0.34).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
}

function scrub(scene: T.Scene) {
  const rand = T.MathUtils.seededRandom;
  rand(278);
  const bushes = new Model();
  for (let i = 0; i < 126; i++) {
    const z = 16 - rand() * 53;
    const x = edge(z) - 6.35 - rand() * 1.65;
    const size = 0.1 + rand() ** 2 * 0.46;
    for (let j = 0; j < 13; j++) {
      const a = x + (rand() - 0.5) * size * 2;
      const b = z + (rand() - 0.5) * size * 3;
      const radius = size * (0.18 + rand() * 0.46);
      const bush = new T.IcosahedronGeometry(radius).scale(1, 0.85, 1.2);
      bushes.part(bush, [0x58603a, 0x797439, 0xa28a49][j % 3], a, height(a, b) + radius * 0.46, b);
    }
  }
  const mesh = bushes.mesh();
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.enable(3);
  scene.add(mesh);
}

export function headland(scene: T.Scene) {
  const rand = T.MathUtils.seededRandom;
  rand(154);
  const cliffs = new Model();
  // Overlapping outcrops recede in steps. Compress the tops only,
  // keeping a chipped foot and a common direction of bedding.
  for (let tier = 0; tier < 3; tier++) {
    for (let z = 16; z > -42; ) {
      const width = 0.65 + tier * 0.46 + rand() * 1.15;
      const x = edge(z) - 7.3 - tier * 2.45 - rand() * 0.94;
      const h = (0.32 + bluff(z) * (0.2 + 0.15 * tier)) * (0.67 + rand() * 0.55);
      const g = new T.DodecahedronGeometry(1, 4).rotateY(rand() * 6);
      const v = g.attributes.position;
      for (let i = 0; i < v.count; i++) {
        const y = v.getY(i);
        v.setY(i, Math.min(y, 0.64 + 0.08 * y) - 0.13 * v.getZ(i));
      }
      g.scale(1.12 + tier * 0.68, h, width).computeVertexNormals();
      cliffs.part(g, rand() > 0.5 ? 0x755953 : 0x91766a, x, height(x, z) - 0.08, z);
      z -= width * (1 + rand() * 0.65);
    }
  }
  // Talus catches the grazing light at the foot of the cliff.
  // Keep the apron beyond the inland limit of the walk.
  for (let i = 0; i < 95; i++) {
    const z = 14 - rand() * 49;
    const r = 0.08 + rand() ** 2 * 0.57;
    const x = edge(z) - 5.86 - r - rand() * 0.96;
    const stone = new T.DodecahedronGeometry(r, 1).rotateY(rand() * 6).scale(1, 0.81, 1.34);
    cliffs.part(stone, rand() > 0.5 ? 0x877064 : 0x675859, x, height(x, z) - r * 0.16, z);
  }
  coastalFirs(scene);
  const mesh = cliffs.mesh();
  weatherStone(mesh.geometry);
  scrub(scene);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.enable(3);
  scene.add(mesh);
}

export function goldenSky(scene: T.Scene, dir: T.Vector3) {
  const dome = new T.SphereGeometry(220, 512, 192);
  const v = dome.attributes.position;
  const colors = new T.BufferAttribute(new Float32Array(v.count * 3), 3);
  const dusk = new Float32Array(v.count * 3);
  const cloud = new T.Color("#9f5a48");
  const ray = new T.Vector3();
  const c = new T.Color(),
    top = new T.Color("#808dae"),
    horizon = new T.Color("#ff9c4f");
  for (let i = 0; i < v.count; i++) {
    ray.fromBufferAttribute(v, i).normalize();
    const a = ray.distanceTo(dir);
    c.copy(horizon).lerp(top, Math.min(1, Math.max(0, ray.y) * 2.1));
    const u = ray.x / Math.max(0.035, ray.y + 0.12),
      w = ray.z / Math.max(0.035, ray.y + 0.12);
    const mist = Math.sin(u * 2 + w) + Math.sin(w * 3 - u) + Math.cos(u * 6 + w * 2) * 0.43;
    c.lerp(
      cloud,
      0.78 * T.MathUtils.smoothstep(mist, 0.4, 1.7) * T.MathUtils.smoothstep(ray.y, 0.025, 0.09),
    );
    const band = Math.exp(-Math.max(0, ray.y) * 36);
    const haze = 0.7 * Math.max(0, mist) * Math.max(0, ray.y);
    dusk[3 * i] = 0.038 + 0.92 * band;
    dusk[3 * i + 1] = 0.046 + 0.13 * band;
    dusk[3 * i + 2] = 0.145 + 0.035 * band - 0.057 * Math.min(haze, 1);
    const glow = 0.016 / (0.008 + a * a);
    colors.setXYZ(i, c.r + glow, c.g + 0.51 * glow, c.b + 0.072 * glow);
  }
  dome.setAttribute("color", colors);
  const sky = new T.Mesh(
    dome,
    new T.MeshBasicMaterial({
      side: T.BackSide,
      vertexColors: true,
      fog: false,
      depthWrite: false,
    }),
  );
  const disc = new T.Mesh(
    new T.SphereGeometry(3.64, 64, 32),
    new T.MeshBasicMaterial({ color: new T.Color(16, 10, 2.3), fog: false }),
  );
  disc.position.copy(dir).multiplyScalar(200);
  sky.add(disc);
  sky.renderOrder = -2;
  sky.layers.enable(3);
  scene.add(sky);
  const day = colors.array.slice();
  const initial = dir.clone();
  let previous = -1;
  return {
    sky,
    sunset: (k: number) => {
      if (previous === k) return;
      previous = k;
      for (let i = 0; i < day.length; i++) colors.array[i] = day[i] + (dusk[i] - day[i]) * k;
      colors.needsUpdate = true;
      sky.quaternion
        .setFromUnitVectors(initial, dir)
        .slerp(new T.Quaternion(), T.MathUtils.smoothstep(k, 0.84, 1));
      disc.material.color.setRGB(16, 10, 2.3).multiplyScalar(1 - k);
      disc.visible = dir.y > -0.02;
    },
  };
}

// Irregular whorls of drooping boughs keep sky visible through the crowns.
function coastalFirs(scene: T.Scene) {
  const rand = T.MathUtils.seededRandom;
  rand(912);
  const grove = new Model();
  for (let i = 0; i < 67; i++) {
    const z = 14 - 42 * rand();
    const x = edge(z) - 13.4 - 6 * rand();
    const y = height(x, z);
    const size = (0.95 + 1.05 * bluff(z)) * (0.55 + 0.75 * rand());
    const lean = size * (rand() - 0.65) * 0.16;
    grove.part(
      new T.CylinderGeometry(0.003, 0.022, 1.03, 7)
        .scale(size, size, size)
        .rotateZ(-Math.atan(lean / size)),
      0x49352e,
      x + lean / 2,
      y + size * 0.49,
      z,
    );
    const tint = [0x334539, 0x26393a, 0x435039][i % 3];
    for (let layer = 0; layer < 10; layer++) {
      const t = 0.22 + layer * 0.085;
      for (let j = 0; j < 7; j++) {
        const angle = ((j + rand() * 0.54) * Math.PI * 2) / 7 + layer * 2.4;
        const span = size * (1.12 - t) * (0.12 + rand() * 0.079);
        const g = new T.IcosahedronGeometry(1)
          .scale(span, 0.033 * size, span * 0.42)
          .rotateZ(-0.24 - rand() * 0.4)
          .translate(span * 0.68, 0, 0)
          .rotateY(angle);
        grove.part(
          g,
          rand() < 0.23 ? 0x58633e : tint,
          x + lean * t,
          y + size * (t + rand() * 0.04),
          z,
        );
      }
    }
  }
  const mesh = grove.mesh();
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.enable(3);
  scene.add(mesh);
}
