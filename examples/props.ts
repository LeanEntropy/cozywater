import { Floater, type Tier, type Water } from "cozywater";
import type { Water as GPUWater } from "cozywater/webgpu";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Bake the palette into vertices so all parts of one prop draw together.
export class Model {
  private parts: T.BufferGeometry[] = [];
  part(g: T.BufferGeometry, color: number, x: number, y: number, z: number) {
    const part = g.index ? g.toNonIndexed() : g;
    part.deleteAttribute("uv");
    const colors = new T.BufferAttribute(new Float32Array(part.attributes.position.count * 3), 3);
    const c = new T.Color(color);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
    part.setAttribute("color", colors);
    this.parts.push(part.translate(x, y, z));
  }
  mesh() {
    const geometry = mergeGeometries(this.parts);
    return new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.83 }),
    );
  }
}

export function crate() {
  const m = new Model();
  const oak = 0xe29042,
    metal = 0x334351;
  m.part(new T.BoxGeometry(1.19, 1.19, 1.19), 0x522e28, 0, 0, 0);
  for (let i = -2; i <= 2; i++) {
    const c = [0xcf692c, 0xb95323, 0xc56127, 0xd47036, 0xc35a2a][i + 2];
    m.part(new T.BoxGeometry(0.229, 0.04, 1.18), c, i * 0.235, 0.6, 0);
    for (const side of [-1, 1]) {
      m.part(new T.BoxGeometry(0.04, 0.229, 1.18), c, side * 0.6, i * 0.235, 0);
      m.part(new T.BoxGeometry(1.18, 0.229, 0.04), c, 0, i * 0.235, side * 0.6);
    }
  }
  for (const s of [-1, 1]) {
    m.part(new T.BoxGeometry(1.35, 0.14, 0.14), oak, 0, 0.59, s * 0.59);
    m.part(new T.BoxGeometry(0.14, 0.14, 1.05), oak, s * 0.59, 0.59, 0);
    m.part(new T.BoxGeometry(1.42, 0.13, 0.07).rotateZ(0.75 * s), oak, 0, 0, s * 0.64);
    m.part(new T.BoxGeometry(0.07, 0.13, 1.42).rotateX(0.75 * s), oak, s * 0.64, 0, 0);
    for (const t of [-1, 1]) {
      m.part(new T.BoxGeometry(0.14, 1.14, 0.14), oak, t * 0.59, -0.05, s * 0.59);
      m.part(new T.BoxGeometry(0.23, 0.195, 0.23), metal, t * 0.565, 0.575, s * 0.565);
      m.part(new T.CylinderGeometry(0.029, 0.034, 0.015, 8), 0xf6c473, t * 0.59, 0.68, s * 0.59);
    }
  }
  m.part(new T.BoxGeometry(1.36, 0.06, 0.14).rotateY(0.785), oak, 0, 0.645, 0);
  return m.mesh();
}

export function floating(
  scene: T.Scene,
  water: Pick<Water, "sample" | "heightAt" | "addWakeSource">,
  model: T.Mesh,
  radius: number,
  halfLength = radius,
  drift = false,
  strength = 1,
) {
  scene.add(model);
  // A drifting object moves at the local current, including when recycled upstream.
  const source = drift
    ? {
        pose: () => {
          const { x, z } = model.position;
          const { flowX: vx, flowZ: vz } = water.sample(x, z);
          return { x, z, vx, vz, yaw: model.rotation.y };
        },
      }
    : { object: model };
  water.addWakeSource({
    ...source,
    footprint: "box",
    radius,
    halfLength,
    reserved: true,
    strength,
  });
  const float = new Floater(water, { points: "quad", radius, tilt: 1, ease: 0.22 });
  return (x: number, z: number, yaw: number) => {
    float.update({ x, z }, yaw);
    model.position.set(x, float.y, z);
    model.rotation.set(float.pitch, yaw, float.roll, "YXZ");
  };
}

/**
 * Bow ripples as the Tarn raft makes them (demos/tarn/vessel.ts), for a slow box of half width
 * `half`: two discs at the leading corners pulse with the distance travelled.
 * Ripples run at about 40 cells a second, so a small fine patch slows them down to `pace` in m/s.
 * Slightly slower than the box, they sweep back from its corners and stay close. Choppy water
 * hides them unless `push` is higher.
 */
export function bowRipples(
  water: Pick<Water, "enableInteractive" | "addDisturber">,
  model: T.Object3D,
  half: number,
  pace: number,
  onTier: Set<(tier: Tier) => void>,
  push = 1,
) {
  const scale = half / 0.5;
  const last = { x: 0, z: 0 };
  let travel = 0;
  function follow() {
    const { x, z } = model.position;
    const step = Math.hypot(x - last.x, z - last.z);
    if (step < 1) travel += step / scale;
    return Object.assign(last, { x, z });
  }
  function enable() {
    if (!water.enableInteractive({ size: pace * 10, resolution: 400, follow })) return;
    for (const side of [-1, 1])
      water.addDisturber({
        position: () => {
          const angle = model.rotation.y + (side * Math.PI) / 4;
          return {
            x: model.position.x + half * Math.sin(angle),
            z: model.position.z + half * Math.cos(angle),
          };
        },
        radius: 0.17 * scale,
        get strength() {
          const phase = 5.7 * travel + 1.3 * side + Math.sin(3.5 * travel + side);
          return push * scale * (0.011 + 0.034 * Math.max(0, Math.sin(phase)));
        },
      });
  }
  enable();
  onTier.add(enable);
}

export async function bank(
  scene: T.Scene,
  water: Pick<Water, "sample" | "heightAt" | "addWakeSource" | "addObstacle"> &
    Partial<Pick<Water, "applySwash"> & Pick<GPUWater, "applyShore">>,
  height: (x: number, z: number) => number,
  segments = 300,
  allowStone: (x: number, z: number) => boolean = () => true,
  /** strength of the rings that leave rocks in the water, none by default */
  reflect?: number,
) {
  const g = new T.PlaneGeometry(80, 80, segments, segments).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const sand = new T.Color(0xf1bf80);
  const colors = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
  const rand = T.MathUtils.seededRandom;
  rand(21);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      y = height(x, z);
    p.setY(i, y);
    const k = 0.96 + 0.11 * rand() + 0.05 * Math.sin(7 * y + Math.cos(x * 2));
    colors.setXYZ(i, sand.r * k, sand.g * k, sand.b * k);
  }
  g.setAttribute("color", colors);
  g.computeVertexNormals();
  let material: T.MeshStandardMaterial | import("three/webgpu").MeshStandardNodeMaterial;
  if (water.applyShore) {
    const { MeshStandardNodeMaterial } = await import("three/webgpu");
    material = new MeshStandardNodeMaterial({ vertexColors: true });
    water.applyShore(material);
  } else {
    material = new T.MeshStandardMaterial({ vertexColors: true });
    water.applySwash?.(material);
  }
  const terrain = new T.Mesh(g, material);
  terrain.receiveShadow = true;
  scene.add(terrain);
  const stones = new Model();
  function rock(x: number, z: number, radius: number, y = Math.max(0, height(x, z)), solid = true) {
    const g = new T.DodecahedronGeometry(radius, 1).rotateY(rand() * 6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = p.getX(i) / radius,
        b = p.getY(i) / radius,
        c = p.getZ(i) / radius;
      p.setY(i, radius * (Math.min(0.73, b) * 0.87 + a * 0.19 + Math.sin(c * 6 + a * 4) * 0.062));
    }
    g.computeVertexNormals();
    stones.part(g, [0x726363, 0x99847a, 0x726e70, 0xb49d89][Math.floor(rand() * 4)], x, y, z);
    if (!solid || y > 0) return;
    const foot = { x, z, radius: radius * 0.96 };
    if (reflect === undefined) water.addObstacle(foot);
    else water.addObstacle({ ...foot, reflect });
  }
  for (let i = 0; i < 1300; i++) {
    const x = rand() * 36 - 18,
      z = rand() * 32 - 18;
    const h = height(x, z);
    if (h > 0.06 && allowStone(x, z)) rock(x, z, 0.025 + rand() ** 5 * (h > 0.35 ? 0.55 : 0.13), h);
  }
  return { rock, stones, terrain };
}
