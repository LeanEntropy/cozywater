import * as T from "three";
import { Model } from "../../../props";
import { edge, height } from "./shore";

const stations = [14, 18, 22, 26, 30];
export const end = stations[stations.length - 1] + 3;
export const startZ = 3;

export function posts(scene: T.Scene, lights: T.PointLight[]) {
  const model = new Model();
  model.part(new T.CylinderGeometry(0.24, 0.32, 0.28, 7), 0x534844, 0, 0.09, 0);
  model.part(new T.CylinderGeometry(0.19, 0.21, 0.17, 6), 0x74665b, 0, 0.3, 0);
  model.part(new T.BoxGeometry(0.112, 1.1, 0.112), 0x633b24, 0, 0.85, 0);
  for (const y of [1.29, 1.64]) model.part(new T.BoxGeometry(0.4, 0.055, 0.4), 0x462d21, 0, y, 0);
  for (const x of [-0.153, 0.153])
    for (const z of [-0.153, 0.153])
      model.part(new T.BoxGeometry(0.028, 0.35, 0.028), 0x382723, x, 1.46, z);
  model.part(new T.ConeGeometry(0.43, 0.19, 4).rotateY(Math.PI / 4), 0x443735, 0, 1.75, 0);
  model.part(new T.SphereGeometry(0.045, 8, 6), 0xad793a, 0, 1.85, 0);
  const frame = model.mesh();
  const dark = new T.Color(0x46372e),
    hot = new T.Color(8, 1.45, 0.045);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Missing lantern canvas");
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [t, a] of [
    [0, 1],
    [0.24, 0.46],
    [0.54, 0.11],
    [1, 0],
  ])
    glow.addColorStop(t, `rgba(255,255,255,${a})`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const halo = new T.CanvasTexture(canvas);
  const lamps = stations.map((at, i) => {
    const post = frame.clone();
    const z = startZ - at,
      x = edge(z) - 2.22;
    post.position.set(x, height(x, z), z);
    post.layers.enable(3);
    post.castShadow = post.receiveShadow = true;
    const pane = new T.Mesh(
      new T.BoxGeometry(0.3, 0.31, 0.3),
      new T.MeshBasicMaterial({ color: dark }),
    );
    pane.position.y = 1.46;
    pane.layers.enable(3);
    const light = new T.PointLight(0xff9237, 0, 5);
    light.name = `Beach lamp ${i + 1}`;
    lights.push(light);
    light.layers.enable(3);
    const bloom = new T.Sprite(
      new T.SpriteMaterial({
        map: halo,
        color: 0xff740e,
        opacity: 0,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    bloom.scale.setScalar(1.7);
    bloom.layers.enable(3);
    pane.add(light, bloom);
    post.add(pane);
    scene.add(post);
    return { post, at, pane, light, bloom, age: 0, on: false };
  });
  // `reach(i, post)` says whether the duck has come to the next unlit
  // lantern. The film lights them in order as it passes; free play
  // lights whichever one the duck swims up to.
  let lit = 0;
  const update = (dt: number, reach: (i: number, post: T.Vector3, at: number) => boolean) => {
    for (const [i, lamp] of lamps.entries()) {
      if (!lamp.on && reach(i, lamp.post.position, lamp.at)) {
        lamp.on = true;
        lit++;
      }
      if (lamp.on) {
        lamp.age += dt;
        const gain = T.MathUtils.smoothstep(lamp.age, 0, 0.32);
        lamp.pane.material.color.lerpColors(dark, hot, gain);
        lamp.bloom.material.opacity = gain * 0.68;
        lamp.light.intensity = gain * (10 + 6 * Math.exp(-lamp.age * 3));
      }
    }
    return { lit };
  };
  function reset() {
    lit = 0;
    for (const lamp of lamps) {
      lamp.on = false;
      lamp.age = 0;
      lamp.pane.material.color.copy(dark);
      lamp.bloom.material.opacity = 0;
      lamp.light.intensity = 0;
    }
  }
  return { update, reset, lit: () => lit };
}
