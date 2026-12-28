import { bowRipples, crate, floating } from "../props";
import { stage } from "../stage";

const { water, scene, start, onTier } = await stage(
  "pond",
  "The floating box",
  "Drag to orbit · Zoom in to see each corner ride the swell",
  [1, 3.6, 7],
  [0, 0, 0],
);
// Add a breeze to the normally still pond so the four probes see different heights.
water.setPreset({ wakeFoam: 1.6, calm: 0.72, swell: 1, swellDepth: 4 });
const box = crate();
const place = floating(scene, water, box, 0.66, 0.66, false, 0.12);
bowRipples(water, box, 0.66, 1, onTier, 2);
start((time) => {
  const a = time * 0.84;
  place(2.1 * Math.sin(a), 1.1 * Math.cos(a), Math.atan2(2.1 * Math.cos(a), -1.1 * Math.sin(a)));
});
