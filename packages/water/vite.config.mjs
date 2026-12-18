import { defineConfig } from "vite";

export default defineConfig({
  envDir: false,
  build: {
    target: "es2022",
    minify: false,
    lib: {
      entry: {
        webgpu: "src/webgpu.ts",
        index: "src/index.ts",
        "bake/index": "src/bake/index.ts",
        "debug/index": "src/debug/index.ts",
      },
      formats: ["es"],
      fileName: (_, name) => name + ".js",
    },
    rolldownOptions: { external: ["three", "three/webgpu", "three/tsl"] },
  },
});
