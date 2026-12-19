import type { Water } from "cozywater";
import * as T from "three";
import { Model } from "../../../props";
import { rubberDuck } from "../duck";
import { chase, clearOf, Helm } from "../helm";
import { raft } from "../timber";
import { vessel } from "../vessel";

// Arc length keeps forward and reverse speeds constant through the bend.
const route = new T.CatmullRomCurve3([
  new T.Vector3(1.75, 0, 9),
  new T.Vector3(0.18, 0, 5.3),
  new T.Vector3(-1.6, 0, 0),
  new T.Vector3(-0.55, 0, -1.65),
  new T.Vector3(1.6, 0, -2),
  new T.Vector3(3.35, 0, -1.64),
]);
const length = route.getLength();
// The inner foot of the mossy boulder bank on the left of the ford, plus
// the hull, as laid out by the lookdev scene. Open water past its end.
function bank(z: number) {
  const foot = -4.2 - 0.29 * z + 2.65 * T.MathUtils.smoothstep(z, 1, 4);
  return (
    T.MathUtils.lerp(
      Math.max(foot, z < -1.5 ? -2.7 : -9),
      -6.9,
      T.MathUtils.smoothstep(z, 5.2, 7),
    ) + 0.9
  );
}
const halfWidth = 0.77;
const halfLength = 1.05;
export function approach(
  scene: T.Scene,
  water: Pick<Water, "sample" | "heightAt" | "addWakeSource" | "splash">,
  camera: T.PerspectiveCamera,
  bed: (x: number, z: number) => number,
  pilings: number[][] = [],
) {
  const boat = raft();

  boat.castShadow = boat.receiveShadow = true;
  boat.layers.enable(3);
  const { place } = vessel(scene, water, boat, { halfWidth, halfLength });
  const timber = new Model();
  for (const [x, z, angle, size] of [
    [2.8, 5.75, 0.58, 2.8],
    [-1.36, 6.5, -0.65, 2.45],
    [3.7, 4.85, 0.42, 1.7],
  ]) {
    const y = bed(x, z) + 0.12;
    timber.part(
      new T.CylinderGeometry(0.12, 0.17, size, 12).rotateZ(-Math.PI / 2).rotateY(angle),
      0x583627,
      x,
      y,
      z,
    );
    for (const side of [-1, 1]) {
      timber.part(
        new T.CylinderGeometry(0.106, 0.106, 0.012, 12).rotateZ(-Math.PI / 2).rotateY(angle),
        0xcb9152,
        x + (side * Math.cos(angle) * size) / 2,
        y,
        z - (side * Math.sin(angle) * size) / 2,
      );
      timber.part(
        new T.CylinderGeometry(0.034, 0.07, 0.44, 8)
          .rotateZ(side * 1.15)
          .rotateY(angle + side * 0.9),
        0x634124,
        x + side * 0.35 * Math.cos(angle),
        y + 0.065,
        z - side * 0.35 * Math.sin(angle),
      );
    }
  }
  const logs = timber.mesh();
  logs.castShadow = logs.receiveShadow = true;
  scene.add(logs);
  boat.name = "Raft";
  const duck = rubberDuck(1.15);
  duck.position.set(0, 0.208, -0.12);
  duck.rotation.y = Math.PI;
  boat.add(duck);
  const centre = new T.Vector3(),
    tangent = new T.Vector3();
  let distance = 0,
    lateral = 0,
    heading = 0;
  // The film: the raft drifts along the fixed route under a choreographed
  // camera. Nothing the player presses reaches it.
  function ride(dt: number) {
    distance = T.MathUtils.clamp(distance + dt * 1.62, 0, length);
    const u = distance / length;
    route.getPointAt(u, centre);
    route.getTangentAt(u, tangent);
    const limit = 1.22 * (1 - T.MathUtils.smoothstep(u, 0.38, 0.68));
    lateral = T.MathUtils.clamp(T.MathUtils.damp(lateral, 0, 2, dt), -limit, limit);
    heading = Math.atan2(-tangent.x, -tangent.z);
    place(centre.x - lateral * tangent.z, centre.z + lateral * tangent.x, heading);
    const yaw = 0,
      tilt = 0;
    const t = T.MathUtils.smoothstep(centre.z, 0, 9);
    const focusX =
      boat.position.x * (0.66 * t) + 0.56 * (1 - t) + 2.53 * T.MathUtils.smoothstep(u, 0.68, 1);
    // Keep the far pair of posts above the raft in frame as it turns broadside.
    const arrival = T.MathUtils.smoothstep(u, 0.76, 1);
    const focusZ = centre.z * 0.93 + 0.3 * (1 - t) - 0.88 * arrival;
    const angle = Math.atan2(7, 9) + tilt + 0.32 * t + 0.1 * (1 - t);
    const radius = Math.sqrt(130) - 2.25 * t + 0.54 * (1 - t) - 0.45 * arrival;
    camera.position.set(
      focusX + radius * Math.cos(angle) * Math.sin(yaw),
      radius * Math.sin(angle),
      focusZ + radius * Math.cos(angle) * Math.cos(yaw),
    );
    camera.lookAt(focusX, 0, focusZ);
    return u;
  }
  ride(0);
  // Free play: paddle anywhere on the ford. The pilings and an invisible
  // edge where the gravel bed and its stones end keep the raft in the cove.
  const helm = new Helm({
    speed: 1.7,
    reverse: 0.9,
    accel: 1.7,
    drag: 1,
    turn: 1.1,
    room: (x, z) => Math.min(x - bank(z), 9.6 - x, z + 7, 12.5 - z, clearOf(pilings, 1.1, x, z)),
  });
  helm.set(boat.position.x, boat.position.z, heading);
  const follow = chase(camera, { distance: 5.6, height: 3.6, aim: 0, ahead: 1.1 });
  function paddle(dt: number, forward: number, turn: number, yaw: number, tilt: number) {
    helm.step(dt, forward, turn);
    heading = helm.heading;
    place(helm.x, helm.z, heading);
    follow(dt, helm.x, 0, helm.z, heading, yaw, tilt);
    return helm;
  }
  // Start the film from the top, or take over wherever it is.
  function rewind() {
    distance = lateral = 0;
  }
  function takeOver() {
    helm.set(boat.position.x, boat.position.z, heading);
    follow(0, helm.x, 0, helm.z, heading, 0, 0);
  }
  return { ride, paddle, rewind, takeOver, raft: boat };
}
