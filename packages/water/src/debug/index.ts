import type { Water } from "../water.js";

// A structural subset so applications can pass their existing lil-gui instance.
interface Folder {
  add(object: object, property: string, min: number, max: number, step: number): unknown;
  destroy(): void;
}

export function addWaterGui(gui: { addFolder(title: string): Folder }, water: Water) {
  const folder = gui.addFolder("Water");
  folder.add(water.look, "calm", 0, 1, 0.01);
  folder.add(water.look, "flowSpeed", 0, 5, 0.01);
  // A preset transition replaces the shore object each frame.
  const controls = {
    get variation() {
      return water.look.shore.variation;
    },
    set variation(value: number) {
      water.look.shore.variation = value;
    },
  };
  folder.add(controls, "variation", 0, 1, 0.01);
  return folder;
}

export { extendShader, inject } from "../webgl2/hooks.js";
export { sceneLighting } from "../webgl2/lighting.js";
export { PlanarReflection } from "../webgl2/reflection.js";
export { SceneSources } from "../webgl2/sceneSources.js";
