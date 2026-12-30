import * as T from "three";
import { deckLantern } from "../demos/tarn/duck";
import { Model } from "../props";

const rand = T.MathUtils.seededRandom;
const JETTY = { x: 5, from: -25, to: -15.5 };

const edge = (x: number) => -23 - 0.011 * x * x + 2.2 * Math.sin(x * 0.13) + Math.sin(x * 0.31 + 2);

/** Low wooded land along the far side. It drops steeply into deep water, so there is no beach. */
function ground(x: number, z: number) {
  const inland = edge(x) - z;
  const hills = 3.2 + 2.6 * Math.sin(x * 0.055 + 0.6) + 1.3 * Math.sin(x * 0.12 + z * 0.07);
  return (
    T.MathUtils.lerp(-3, 0.5, T.MathUtils.smoothstep(inland, -1, 0.6)) +
    hills * T.MathUtils.smoothstep(inland, 0.5, 26)
  );
}

function land() {
  const g = new T.PlaneGeometry(220, 64, 220, 64).rotateX(-Math.PI / 2).translate(0, 0, -52);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  return new T.Mesh(g, new T.MeshStandardMaterial({ color: "#26363a", roughness: 1 }));
}

function firs() {
  const m = new Model();
  rand(7);
  for (let i = 0; i < 260; i++) {
    const x = rand() * 170 - 85,
      z = -20 - 0.011 * x * x - rand() * 26;
    const y = ground(x, z),
      size = 2.2 + 2.6 * rand(),
      shade = [0x1b2f31, 0x20383a, 0x182a30][Math.floor(rand() * 3)];
    if (y < 0.7 || Math.hypot(x - JETTY.x, z + 24) < 3.5) continue;
    for (const [k, r] of [
      [0.32, 0.27],
      [0.58, 0.21],
      [0.82, 0.13],
    ])
      m.part(
        new T.ConeGeometry(size * r, size * 0.46, 7).rotateY(rand()),
        shade,
        x,
        y + size * k,
        z,
      );
  }
  const trees = m.mesh();
  trees.material.roughness = 1;
  return trees;
}

function jetty() {
  const m = new Model();
  for (let z = JETTY.from; z < JETTY.to; z += 0.34)
    m.part(new T.BoxGeometry(1.5, 0.08, 0.3), 0x6b5140, JETTY.x, 0.62, z);
  for (let z = JETTY.from + 2.4; z <= JETTY.to; z += 2.2)
    for (const side of [-0.66, 0.66])
      m.part(new T.CylinderGeometry(0.1, 0.1, 3.4, 8), 0x4a3a30, JETTY.x + side, -0.85, z);
  m.part(new T.BoxGeometry(0.12, 1.5, 0.12), 0x4a3a30, JETTY.x + 0.6, 1.4, JETTY.to - 0.5);
  return m.mesh();
}

function halo() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const r = Math.hypot((i % size) - 31.5, Math.floor(i / size) - 31.5) / 32;
    data.set([255, 255, 255, 255 * Math.max(0, 1 - r) ** 2.6], i * 4);
  }
  const map = new T.DataTexture(data, size, size);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}
const soft = halo();

/** The deck lantern of the rafts, larger, with a halo. `power` sets its glints on the water. */
export function lantern(scale: number, power: number, reach: number) {
  const model = deckLantern();
  model.scale.setScalar(scale);
  const light = model.children.find((child) => child instanceof T.PointLight);
  if (!(light instanceof T.PointLight)) throw Error("Missing lantern light");
  light.intensity = power;
  light.distance = reach;
  const glow = new T.Sprite(
    new T.SpriteMaterial({
      map: soft,
      color: "#ff9a3c",
      opacity: 0.55,
      depthWrite: false,
      blending: T.AdditiveBlending,
      fog: false,
    }),
  );
  glow.position.y = 0.11;
  glow.scale.setScalar(1.1);
  model.add(glow);
  return { model, light };
}

/** Land, trees and a jetty with a lantern at its end, and a second lantern on the bank. */
export function shoreline(scene: T.Scene) {
  scene.add(land(), firs(), jetty());
  const end = lantern(1.7, 34, 7);
  end.model.position.set(JETTY.x + 0.6, 2.15, JETTY.to - 0.5);
  const bank = lantern(1.7, 40, 9);
  const x = -9,
    z = edge(x) - 0.9;
  const y = ground(x, z);
  const post = new Model();
  post.part(new T.BoxGeometry(0.14, 1.9, 0.14), 0x4a3a30, x, y + 0.8, z);
  bank.model.position.set(x, y + 1.75, z);
  scene.add(post.mesh(), end.model, bank.model);
  return [end, bank];
}

/** Dark sky with the moon where the light comes from, and a few stars. */
export function nightSky(scene: T.Scene, moonlight: T.DirectionalLight, horizon: T.Color) {
  const g = new T.SphereGeometry(200, 64, 48);
  const p = g.attributes.position;
  const colors = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
  const moon = moonlight.position.clone().normalize();
  const zenith = new T.Color("#0a1430"),
    haze = new T.Color("#3d5577"),
    ray = new T.Vector3(),
    color = new T.Color();
  for (let i = 0; i < p.count; i++) {
    ray.fromBufferAttribute(p, i).normalize();
    color.copy(horizon).lerp(zenith, T.MathUtils.smoothstep(ray.y, 0, 0.55));
    const near = Math.max(0, moon.dot(ray)) ** 24;
    color.lerp(haze, 0.55 * near * T.MathUtils.smoothstep(ray.y, -0.02, 0.1));
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  g.setAttribute("color", colors);
  const basic = (color: string) => new T.MeshBasicMaterial({ color, fog: false });
  const sky = new T.Mesh(
    g,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false }),
  );
  const disc = new T.Mesh(new T.SphereGeometry(3.4, 32, 24), basic("#fff3d6"));
  disc.position.copy(moon).multiplyScalar(185);
  // Small solids, because WebGPU draws points one pixel wide.
  const stars = new T.InstancedMesh(new T.OctahedronGeometry(0.22), basic("#b9c8e6"), 260);
  const at = new T.Matrix4();
  rand(19);
  for (let i = 0; i < stars.count; i++) {
    const turn = rand() * 2 * Math.PI,
      y = 0.12 + 0.85 * rand(),
      size = 0.5 + rand() ** 3;
    ray.set(Math.cos(turn) * Math.sqrt(1 - y * y), y, Math.sin(turn) * Math.sqrt(1 - y * y));
    ray.multiplyScalar(190);
    stars.setMatrixAt(i, at.makeScale(size, size, size).setPosition(ray));
  }
  sky.add(disc, stars);
  scene.add(sky);
  return sky;
}
