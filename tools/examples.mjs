import { resolve } from "node:path";
import { build, createServer } from "vite";

const input = [
  "",
  "hello-water",
  "island",
  "pond-floating-box",
  "lake-shore-sdf",
  "river",
  "demos/wade",
  "demos/tarn/lake",
  "demos/tarn/shallows",
  "demos/tarn/beach",
  "lookdev-shallows",
  "walls",
  "boat",
  "race",
  "night-wake",
  "spilled-cargo",
  "tide",
  "dry-boat",
  "bench/idle",
].map((name) => resolve("examples", name, "index.html"));
const config = {
  root: resolve("examples"),
  base: "./",
  // Resolve the workspace peer and host to one class identity, even through junctions.
  resolve: { dedupe: ["three"] },
  envDir: false,
  configFile: false,
  build: { target: "es2022", rolldownOptions: { input } },
};
if (process.argv.includes("--dev")) {
  const server = await createServer(config);
  await server.listen();
  server.printUrls();
} else await build(config);
