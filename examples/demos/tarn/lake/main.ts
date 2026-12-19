import { blendPreset, presets, resolvePreset, Water, type WaterOptions } from "cozywater";
import * as T from "three";
import { sceneControls } from "../controls";
import { deckLantern, rubberDuck } from "../duck";
import { chase, clearOf, Helm } from "../helm";
import { stage } from "../stage";
import { driftwood, raft } from "../timber";
import { ripplePatch, vessel } from "../vessel";
import { bed, course, detail, flow, landscape, tangent } from "./valley";

const { renderer, scene, camera, play, quality } = await stage(
  new URLSearchParams(location.search),
);
camera.fov = 45;
camera.far = 550;
camera.updateProjectionMatrix();
camera.position.set(0, 1.5, 43);
camera.lookAt(0, 1.5, 24);
scene.background = new T.Color("#b0b8cc");
scene.fog = new T.FogExp2("#aabed9", 0.0075);
const sun = new T.DirectionalLight("#ffd4a7", 1.68);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(detail[quality].shadow);
Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, far: 112 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias = 0.018;
scene.add(sun, sun.target, new T.HemisphereLight("#d7e6ff", "#bea691", 1.55));
const mist = await landscape(
  scene,
  quality,
  camera.position,
  !(renderer instanceof T.WebGLRenderer),
);
const boat = raft();
boat.name = "Raft";
boat.castShadow = boat.receiveShadow = true;
// The rubber duck rides facing downstream, its lantern on the stern boards.
const duck = rubberDuck(1.15);
duck.position.set(0, 0.208, -0.12);
duck.rotation.y = Math.PI;
const lantern = deckLantern();
lantern.position.set(0.5, 0.208, 0.72);
boat.add(duck, lantern);
const lamps: T.PointLight[] = [];
boat.traverse((o) => {
  o.layers.enable(3);
  if (o instanceof T.PointLight) {
    o.intensity = 1.65;
    o.distance = 2.4;
    lamps.push(o);
  }
});
scene.traverse((o) => {
  if (o instanceof T.Light) o.layers.enable(3);
});
const options = {
  scene,
  camera,
  bounds: { x0: -64, z0: -148, sizeX: 128, sizeZ: 212 },
  quality,
  preset: "pond",
  optics: {
    bentRay: true,
    caustics: "tile",
    causticStrength: 0.12,
    fineGlitter: true,
    spectral: true,
    lamps,
  },
  shore: {
    source: { heightmap: bed },
    flow,
    ramp: { sheet: "#b1b9aa", shallow: "#407686", deep: "#19304b", shelf: 1.6 },
  },
  reflection: { layers: [3], detailLayer: 4 },
} satisfies Omit<WaterOptions, "renderer">;
const water =
  renderer instanceof T.WebGLRenderer
    ? new Water({ ...options, renderer })
    : new (await import("cozywater/webgpu")).Water({ ...options, renderer });
await water.ready;
// A light dawn breeze: glass with cat's paws and a low chop the raft can feel.
// Resolved first so the wind survives the blends below.
const dawn = resolvePreset({
  ...presets.pond,
  wind: 0.14,
  windWaves: 2.7,
  glitter: 0,
  reflection: 1.12,
  shoreFoam: 0,
  wakeFoam: 0.18,
  absorb: 1.25,
});
const lake = { ...presets.lake, glitter: 0.15, wakeFoam: 0.22, windWaves: 1.25 };
const river = {
  ...presets.river,
  swell: 0.32,
  swellDepth: 2,
  wakeFoam: 0.35,
  shore: { ...presets.river.shore, rings: 2, streaks: 0.55 },
};
water.setPreset(dawn);
const rocks = [
  [-5, -39, 1.1],
  [6.6, -46, 1.38],
  [-5.8, -54, 1.55],
  [5.9, -66, 0.87],
  [-4.5, -70, 1.04],
  [6.6, -81, 1.25],
  [-6, -87, 1.5],
];
for (const [side, z, radius] of rocks) {
  const x = course(z) + side;
  const rock = new T.Mesh(
    new T.DodecahedronGeometry(radius, 1),
    new T.MeshStandardMaterial({ color: 0x817a73, flatShading: true }),
  );
  rock.position.set(x, -radius * 0.22, z);
  rock.rotation.set(z, side, 0.22);
  rock.castShadow = rock.receiveShadow = true;
  rock.layers.enable(3);
  scene.add(rock);
  // Obstacles belong to the water and survive a ripple patch toggle.
  water.addObstacle({ x, z, radius });
  water.addWakeSource({ pose: () => ({ x, z, vx: 0, vz: 0 }), radius });
}

// The raft and the drifting log share the vessel wiring of every scene.
const raftHull = vessel(scene, water, boat, { halfWidth: 0.77, halfLength: 1.05 });
const place = raftHull.place;
const wood = driftwood();
wood.name = "Driftwood";
wood.castShadow = wood.receiveShadow = true;
wood.layers.enable(3);
// A log lies on its side and is lighter than the laden raft.
const floatLog = vessel(scene, water, wood, {
  halfWidth: 0.31,
  halfLength: 1.3,
  period: 0.9,
  ripples: false,
}).place;
let logZ = -40,
  logX = course(logZ) + 3.25;
let distance = 0;
ripplePatch(water, () => boat.position, [raftHull]);
const free = {
  free: "W/S to paddle &middot; A/D to turn<br>Right drag to look &middot; C to reset the camera",
  film: "Playing the film &middot; Esc or Stop film to take the paddle",
};
const narrows = {
  free: "Ride the current &middot; W/S to paddle &middot; A/D to turn<br>Right drag to look &middot; C to reset the camera",
  film: free.film,
};
const controls = sceneControls(free);
const title = document.querySelector("h1");
const badge = document.querySelector("small");
const peach = sun.color.clone(),
  day = new T.Color("#fff1d9");
// Free paddling: shore, rocks and the far end of the river bound the raft.
const boulders = rocks.map(([side, z, radius]) => [course(z) + side, z, radius]);
const helm = new Helm({
  speed: 2.65,
  reverse: 1.3,
  accel: 1.6,
  drag: 0.9,
  turn: 1.05,
  room: (x, z) => Math.min(-bed(x, z) - 0.45, z + 144, clearOf(boulders, 0.95, x, z)),
});
helm.set(course(24), 24, 0);
const follow = chase(camera, {
  distance: 7.4,
  height: 3,
  aim: 0.9,
  ahead: 1.6,
  floor: (x, z) => Math.max(0, bed(x, z)),
});
let offset = 0,
  heading = 0,
  inRiver: boolean | undefined;
function rewind() {
  distance = 0;
  offset = 0;
  logZ = -40;
  logX = course(logZ) + 3.25;
}
controls.onFilm((on) => {
  if (on) rewind();
  else helm.set(boat.position.x, boat.position.z, heading);
});
play((dt, frame) => {
  const { film, forward, turn, yaw, tilt } = controls.read();
  let x: number, z: number;
  if (film) {
    // The film: the fixed route and choreographed camera, no input.
    const previous = 24 - distance;
    const previousX = course(previous) + offset;
    const current = water.sample(previousX, previous);
    const speed = Math.max(0, -current.flowZ) + 2.65 / Math.hypot(1, tangent(previous));
    distance = T.MathUtils.clamp(distance + speed * dt, 0, 116);
    z = 24 - distance;
    const room =
      4 * T.MathUtils.smoothstep(distance, 0, 13) - 3.25 * T.MathUtils.smoothstep(distance, 38, 57);
    offset = T.MathUtils.clamp(T.MathUtils.damp(offset, 0, 2, dt), -room, room);
    x = course(z) + offset;
    heading = -Math.atan(tangent(z));
    // The vessel measures its own speed through the water for the bow wave.
    place(x, z, heading);
    const chaseIn = T.MathUtils.smoothstep(distance, 0, 18);
    const radius = 19 - 11 * chaseIn;
    const focus = x - 1.6 * (1 - chaseIn);
    const angle = -Math.atan((course(z - 4) - course(z + 4)) / 8);
    camera.position.set(
      focus + radius * Math.sin(angle),
      1.5 + 1.95 * chaseIn,
      z + radius * Math.cos(angle),
    );
    camera.lookAt(
      focus - 1.8 * chaseIn * Math.sin(heading),
      1.5 - 0.66 * chaseIn,
      z - 1.8 * chaseIn * Math.cos(heading),
    );
  } else {
    // Free play: the raft goes where it is pointed. The river current
    // still carries it a little, as real water would.
    const flowing = water.sample(helm.x, helm.z);
    helm.step(dt, forward, turn, { x: flowing.flowX * 0.6, z: flowing.flowZ * 0.6 });
    ({ x, z, heading } = helm);
    distance += Math.abs(helm.speed) * dt;
    place(x, z, heading);
    follow(dt, x, 0, z, heading, yaw, tilt);
  }
  // The story follows where the raft is, not how it got there.
  const progress = film ? distance : T.MathUtils.clamp(24 - z, 0, 116);
  const entering = progress >= 52;
  if (inRiver !== entering) {
    inRiver = entering;
    if (title) title.textContent = inRiver ? "The Narrows" : "Dawn Tarn";
    if (badge) badge.textContent = inRiver ? "TARN TO TIDE  /  02" : "TARN TO TIDE  /  01";
  }
  controls.say(inRiver ? narrows : free);
  const { flowX, flowZ } = water.sample(logX, logZ);
  if (progress > 49 && logZ > -132) {
    logX += flowX * dt;
    logZ += flowZ * dt;
  }
  floatLog(logX, logZ, Math.atan2(-flowX, -flowZ));
  const morning = T.MathUtils.smoothstep(progress, 18, 82);
  sun.target.position.set(x, 0, z);
  sun.position.set(x + 36, 18 + 28 * morning, z - 26);
  sun.color.lerpColors(peach, day, morning);
  sun.intensity = 1.68 + morning * 1.28;
  const look =
    progress < 44
      ? blendPreset(dawn, lake, T.MathUtils.smoothstep(progress, 9, 44))
      : blendPreset(lake, river, T.MathUtils.smoothstep(progress, 44, 64));
  // The grass bends to the same wind that roughens the water.
  mist(frame / 60, morning, 1 - look.calm, look.windDirDeg);
  water.setPreset(look);
  water.update(dt);
});
