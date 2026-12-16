import { crate, floating } from "../props";
import { stage } from "../stage";

const { water, scene, start } = await stage(
  "pond",
  "The floating box",
  "Four buoyancy probes follow the swell. Drag to orbit.",
  [1, 3.6, 7],
  [0, 0, 0],
);
// Add a breeze to the normally still pond so the four probes see different heights.
water.setPreset({ wakeFoam: 1.6, calm: 0.72, swell: 1, swellDepth: 4 });
const place = floating(scene, water, crate(), 0.66);
start((time) => {
  const a = time * 0.84;
  place(2.1 * Math.sin(a), 1.1 * Math.cos(a), Math.atan2(2.1 * Math.cos(a), -1.1 * Math.sin(a)));
});
