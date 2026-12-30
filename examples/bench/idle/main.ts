import { stage } from "../../stage";

// Open water with no wake source, used only by tools/replay-bench.mjs.
const { start } = await stage(
  "lake",
  "Idle water",
  "Nothing makes a wake here",
  [1, 3.6, 7],
  [0, 0, 0],
);
start();
