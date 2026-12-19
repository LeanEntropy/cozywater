import type { Water } from "cozywater";
import * as T from "three";
import { sceneControls } from "../controls";
import { draft, rubberDuck } from "../duck";
import { chase, clearOf, Helm } from "../helm";
import { type Vessel, vessel } from "../vessel";
import { end, posts, startZ } from "./posts";
import { edge, height } from "./shore";

type Surface = Pick<Water, "sample" | "heightAt" | "addWakeSource">;
const scale = 1.4;
const controlsHint =
  "W/S to paddle &middot; A/D to turn<br>Right drag to look &middot; C to reset the camera";
const filmHint = "Playing the film &middot; Esc or Stop film to take the paddle";

// The rubber duck floats four metres off the waterline, over the gently
// shelving sand beyond the swash, and paddles along the shore. Each
// lantern on the bank lights as the duck passes it.
// Free play lets it swim anywhere off the beach; the film keeps the route.
export function paddle(
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  lamps: T.PointLight[],
  boulders: number[][],
  lowCamera = false,
) {
  const duck = rubberDuck(scale);
  scene.add(duck);
  const lanterns = posts(scene, lamps);
  const title = document.querySelector("aside h1");
  const label = document.querySelector("aside small");
  let last = -1;
  const controls = sceneControls({ free: controlsHint, film: filmHint });
  let distance = 0,
    offshore = 4.2,
    yaw = Math.PI,
    float: Vessel | undefined;
  // Keep to water deep enough that the backwash never strands it, out
  // to where the swell and the fog close in, and clear of the boulders.
  const helm = new Helm({
    speed: 1.45,
    reverse: 0.7,
    accel: 1.9,
    drag: 1.2,
    turn: 1.15,
    room: (x, z) =>
      Math.min(
        x - edge(z) - 3.4,
        14 - (x - edge(z)),
        z + 38,
        12 - z,
        clearOf(boulders, 0.5 * scale, x, z),
      ),
  });
  const follow = chase(camera, {
    distance: 8.2,
    height: 2.1,
    aim: 0.45,
    ahead: 1.2,
    floor: (x, z) => Math.max(0, height(x, z)),
  });
  let started = false;
  controls.onFilm((on) => {
    if (on) {
      distance = 0;
      offshore = 4.2;
      lanterns.reset();
    } else helm.set(duck.position.x, duck.position.z, yaw - Math.PI);
  });
  // The same vessel wiring as the rafts, sized to the duck: its bow wave,
  // wake and bobbing follow how fast it really moves through the water.
  function launch(water: Surface) {
    float = vessel(scene, water, duck, {
      halfWidth: 0.34 * scale,
      halfLength: 0.46 * scale,
      bow: 1,
      draft: draft * scale,
      period: 0.7,
    });
    return float;
  }
  function advance(dt: number) {
    const { film, forward, turn, yaw: look, tilt } = controls.read();
    let x: number, z: number;
    if (film) {
      distance = T.MathUtils.clamp(distance + dt * 1.35, 0, end);
      z = startZ - distance;
      x = edge(z) + offshore;
      // Ease around any boulder on its seaward side, clear of its splash ring.
      for (const [bx, bz, size] of boulders) {
        const clear = size + 0.5 * scale;
        const ease = 1 - T.MathUtils.smoothstep(Math.abs(z - bz), clear, clear + 3);
        x += Math.max(0, bx + clear - x) * ease;
      }
    } else {
      if (!started) helm.set(edge(startZ) + offshore, startZ, yaw - Math.PI);
      helm.step(dt, forward, turn);
      ({ x, z } = helm);
      distance = T.MathUtils.clamp(startZ - z, 0, end);
    }
    started = true;
    const { lit } = lanterns.update(dt, (i, post, at) =>
      film
        ? i === lanterns.lit() && at - distance <= 0.08
        : Math.abs(z - post.z) < 1.3 && x - edge(z) < 6.4,
    );
    const done = lit === 5 ? "All five lanterns are lit &middot; " : "";
    controls.say({
      free: (done || "Swim up to each lantern &middot; ") + controlsHint,
      film: done + filmHint,
    });
    if (label && lit !== last) {
      if (title) title.textContent = lit ? "Lantern Dusk" : "Golden Beach";
      label.textContent = lit ? `TARN TO TIDE  /  06  /  ${lit} of 5 lit` : "TARN TO TIDE  /  05";
      last = lit;
    }
    const dx = x - duck.position.x,
      dz = z - duck.position.z;
    const step = dt ? Math.hypot(dx, dz) : 0;
    if (!film) yaw = helm.heading + Math.PI;
    else if (step > 1e-4) {
      // The beak is +Z. Turn smoothly instead of snapping on reversal.
      const target = Math.atan2(dx, dz);
      const turn = Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw));
      yaw += turn * (1 - Math.exp(-dt * 5));
    }
    if (float) float.place(x, z, yaw, dt);
    else {
      duck.position.set(x, -draft * scale, z);
      duck.rotation.set(0, yaw, 0);
    }
    if (!film) {
      if (camera.fov !== 40) {
        camera.fov = 40;
        camera.updateProjectionMatrix();
      }
      follow(dt, x, duck.position.y, z, yaw - Math.PI, look, tilt);
      return { lit, distance, film };
    }
    // Follow from behind, a little inland so lanterns sit left of the duck.
    const behind = z + (lowCamera ? 17 : 13);
    const eye = edge(behind) * 0.45 + 0.35 + 0.5 * (offshore - 2.2);
    const elevation = lowCamera ? Math.max(height(eye, behind), 0) + 0.8 : 1.49;
    camera.position.set(eye, elevation, behind);
    camera.rotation.set(lowCamera ? -0.167 : -0.197, -0.064, 0, "YXZ");
    if (!lowCamera && distance > 11) {
      const arc = T.MathUtils.smootherstep(distance, 11, end);
      camera.position.lerp(new T.Vector3(7.4, 1.25, -8.8), arc);
      camera.rotation.set(-0.197 + 0.047 * arc, -0.064 + 0.62 * arc, 0, "YXZ");
      camera.fov = 40 + 5 * arc;
      camera.updateProjectionMatrix();
    } else if (camera.fov !== 40) {
      camera.fov = 40;
      camera.updateProjectionMatrix();
    }
    return { lit, distance, film };
  }
  return { advance, launch, duck };
}
