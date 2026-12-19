import type { Water } from "cozywater";
import * as T from "three";
import { floor } from "../../../lookdev-shallows/scene";
import { sceneControls } from "../controls";
import { approach } from "./approach";

// Fine, pale sediment collects on the sheltered side of the ford.
export function sandCover(x: number, z: number) {
  const centre = -1.68 + 0.34 * Math.cos(1.2 * x);
  const pool = Math.exp(-(((x - 0.85) / 4.9) ** 2 + ((z - centre) / 1.55) ** 2));
  // Leave gravel visible between irregular pockets of finer sediment.
  const bars = Math.sin(x * 3 + z) * Math.cos(z * 4 - x) + 0.5 * Math.sin(7 * x + 3 * z);
  return pool * (0.45 + 0.14 * bars);
}

// One gravel shelf feeds the bed, shore bake and submerged props.
export function coveBed(x: number, z: number) {
  const ford = -0.59 + 0.045 * Math.sin(x * 1.4 + z) + 0.035 * Math.sin(3 * z);
  const edge = Math.hypot((z + 1.65 + 0.14 * Math.sin(x * 2)) / 1.92, (x - 1.05) / 5.05);
  return T.MathUtils.lerp(
    ford,
    floor(x, z) - 0.68 * T.MathUtils.smoothstep(z, 3, 8),
    T.MathUtils.smoothstep(edge, 0.34, 1.86),
  );
}
// The sunken boat lies across the scour under the ford.
const wreck = { x: 1.56, z: 1.99 };
const jetty = { x: 3.35, z: -1.64 };
const film = "Playing the film &middot; Esc or Stop film to take the paddle";
export function crossing(
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  water: Pick<Water, "splash" | "sample" | "heightAt" | "addWakeSource">,
  pilings: number[][] = [],
) {
  const { ride, paddle, rewind, takeOver, raft } = approach(scene, water, camera, coveBed, pilings);
  const controls = sceneControls({ free: "", film });
  controls.onFilm((on) => (on ? rewind() : takeOver()));
  let state = "",
    found = false;
  const advance = (dt: number) => {
    const { film: filming, forward, turn, yaw, tilt } = controls.read();
    let next: string;
    if (filming) {
      const u = ride(dt);
      next = u === 1 ? "jetty" : u > 0.63 ? "cove" : "channel";
    } else {
      // Free play: the story follows where the raft is.
      const { x, z } = paddle(dt, forward, turn, yaw, tilt);
      if (Math.hypot(x - wreck.x, z - wreck.z) < 2) found = true;
      next =
        Math.hypot(x - jetty.x, z - jetty.z) < 1.1
          ? "jetty"
          : z < 0.2 && x > -0.8
            ? "cove"
            : "channel";
    }
    if (next + found !== state) {
      state = next + found;
      const cove = next !== "channel";
      document
        .querySelector("aside small")
        ?.replaceChildren(`TARN TO TIDE  /  ${cove ? "04" : "03"}`);
      document.querySelector("aside h1")?.replaceChildren(cove ? "Post Cove" : "Glass Shallows");
      const story = cove
        ? next === "jetty"
          ? "Jetty reached &middot; "
          : ""
        : found
          ? "You found the sunken boat &middot; "
          : "Find the sunken boat &middot; ";
      controls.say({
        free: `${story}W/S to paddle &middot; A/D to turn &middot; Click to splash<br>Right drag to look &middot; C to reset the camera`,
        film,
      });
    }
    // No unseen fish: every ring in the cove comes from the raft or a click.
  };
  return { advance, raft };
}
