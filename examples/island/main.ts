import * as T from "three";
import { raft } from "../demos/wade/models";
import { bank, crate, floating } from "../props";
import { stage } from "../stage";

// A shallow apron gives the advancing film room to spread before the beach rises.
function island(x: number, z: number) {
  const d =
    6 - Math.hypot(x + 1, (z + 2) * 1.2) + 0.38 * Math.sin(1.25 * x + z) + 0.26 * Math.cos(z * 1.9);
  return d * (0.135 + (d < 0 ? Math.min(0.45, -d * 0.092) : 0.025 * d));
}

const { scene, water, controls, start, sun, renderer, params } = await stage(
  "lake",
  "Pine Island",
  "Drag to orbit · Zoom in to watch the swash · Slide toward sunset",
  [4, 6.6, 16],
  [0, 0.6, 0.9],
  {
    source: { heightmap: island },
    swash: { height: 1.12, lace: true },
    foam: { waterline: 1, rings: 0.76, streaks: 1 },
    ramp: { sheet: "#b9eadb", shallow: "#21b6ad", deep: "#11446b", shelf: 2.3 },
  },
);
water.setPreset({
  wind: 0.68,
  calmRange: 0,
  shore: { fetch: 1, distantSwell: 0.08 },
  shelter: 0.28,
  rippleScale: 0.78,
  swell: 0.78,
  swellDepth: 2,
});
controls.minDistance = 8;
controls.maxPolarAngle = 1.32;

// bank applies the matching wet-sand material to the same heightfield on either renderer.
const { rock, stones } = await bank(scene, water, island, 240, undefined, 0.2);
for (const [x, z, r] of [
  [-5, 0, 1.4],
  [-4.2, 0.8, 0.65],
  [-5.8, 1, 0.55],
  [-6.3, 1.4, 0.3],
  [3.7, -2, 1.15],
  [4.4, -1, 0.62],
  [5, -0.5, 0.35],
  [4.8, 0.7, 0.26],
  [-1, -5, 1.3],
  [-0.3, -5.7, 0.75],
])
  rock(x, z, r);

const rand = T.MathUtils.seededRandom;
rand(71);
for (const [x, z, h] of [
  [-3.5, -2, 4.9],
  [-2, -3.4, 3.6],
  [-4.6, -1, 2.7],
  [1.6, -3, 3.1],
  [2.6, -2.1, 2.1],
]) {
  const y = island(x, z);
  stones.part(
    new T.CylinderGeometry(h * 0.018, h * 0.046, h * 0.72, 9),
    0x744229,
    x,
    y + h * 0.32,
    z,
  );
  for (let i = 0; i < 5; i++) {
    const radius = h * (0.253 - i * 0.037);
    // Split each tier into hanging tips so the silhouette breaks up in reflection.
    const green = [0x124537, 0x186448, 0x277951, 0x478945, 0x86b147][i];
    const base = y + h * (0.37 + i * 0.115);
    for (let b = 0; b < 9; b++) {
      const a = (b * Math.PI * 2) / 9 + i * 1.8;
      const length = radius * (0.62 + rand() * 0.22);
      const tip = new T.IcosahedronGeometry(1, 0)
        .scale(radius * 0.44, radius * 0.38, length)
        .rotateX(0.65 + rand() * 0.22)
        .rotateY(a);
      stones.part(
        tip,
        green,
        x + length * 0.73 * Math.sin(a),
        base - h * 0.065,
        z + length * 0.73 * Math.cos(a),
      );
    }
    const crown = new T.ConeGeometry(radius * 0.84, h * 0.34, 11).rotateY(rand() * 6);
    stones.part(crown, green, x, base, z);
  }
}
for (let i = 0; i < 260; i++) {
  const x = rand() * 10 - 6,
    z = rand() * 6 - 5,
    y = island(x, z);
  if (y < 0.36 + rand() * 0.36) continue;
  const r = 0.14 + rand() * 0.44;
  stones.part(
    new T.IcosahedronGeometry(r, 1).scale(1, 0.64, 1),
    rand() < 0.3 ? 0xb5c645 : 0x719934,
    x,
    y,
    z,
  );
  for (let j = -2; j <= 2; j++)
    stones.part(
      new T.ConeGeometry(0.06, r * 1.6, 4).rotateZ(j * 0.4),
      0xc4cd47,
      x - j * 0.1,
      y + r * 0.51,
      z,
    );
}

// Wrap the line around a fixed post. Only the far end moves with the raft.
const anchor = new T.Vector3(1, 0.88, 3.5);
stones.part(new T.CylinderGeometry(0.14, 0.18, 2.1, 12), 0x763d28, 1, 0, 3.5);
stones.part(new T.CylinderGeometry(0.12, 0.12, 0.02, 12), 0xffcc86, 1, 1.05, 3.5);
for (let i = 0; i < 3; i++)
  stones.part(
    new T.TorusGeometry(0.15, 0.029, 6, 16).rotateX(Math.PI / 2),
    0xffc36a,
    1,
    0.93 - i * 0.055,
    3.5,
  );
water.addObstacle({ x: 1, z: 3.5, radius: 0.16, reflect: 0.2 });
const land = stones.mesh();
land.castShadow = land.receiveShadow = true;
scene.add(land);
const boat = raft();
boat.scale.setScalar(1.38);
const cargo = crate();
cargo.scale.setScalar(0.49);
cargo.position.set(0.18, 0.53, 0.19);
boat.add(cargo);
const place = floating(scene, water, boat, 0.96, 1.42);
boat.receiveShadow = cargo.receiveShadow = true;
const line = new T.Mesh(
  new T.CylinderGeometry(0.028, 0.028, 1, 8),
  new T.MeshStandardMaterial({ color: 0xffc276 }),
);
scene.add(line);
const up = new T.Vector3(0, 1, 0),
  end = new T.Vector3();

// The automatic water environment picks up changes to the sun and haze.
const clock = document.querySelector<HTMLInputElement>(".clock input");
const label = document.querySelector("output");
if (!clock || !label) throw Error("Missing time controls");
clock.value = String(Number(params.get("hour") ?? 11) * 60);
const light = () => {
  const mins = clock.valueAsNumber;
  label.value = [Math.floor(mins / 60), String(mins % 60).padStart(2, "0")].join(":");
  clock.setAttribute("aria-valuetext", label.value);
  params.set("hour", String(mins / 60));
  const t = (mins - 660) / 390;
  sun.position.set(9 - 6.5 * t, 16 - 10 * t, -17);
  sun.color.set("#fff0ca").lerp(new T.Color("#ff9d47"), t * t);
  sun.intensity = 3.1;
  const sky = new T.Color("#a1d4ee").lerp(new T.Color("#ffd09b"), t);
  scene.background = sky;
  scene.fog = new T.FogExp2(sky, 0.01);
  for (const obj of scene.children)
    if (obj instanceof T.HemisphereLight) obj.intensity = 1.95 - t * 0.47;
  if (renderer instanceof T.WebGLRenderer) renderer.shadowMap.needsUpdate = true;
};
clock.oninput = light;
light();

start((time) => {
  // Swing in an arc about the post, keeping the same length of line paid out.
  const yaw = 0.91 + 0.125 * Math.sin(time * 0.5);
  place(anchor.x + 2.96 * Math.sin(yaw), anchor.z + 2.96 * Math.cos(yaw), yaw);
  boat.localToWorld(end.set(0, 0.22, -0.82));
  line.position.lerpVectors(anchor, end, 0.5);
  line.scale.y = end.distanceTo(anchor);
  line.quaternion.setFromUnitVectors(up, end.sub(anchor).normalize());
});
