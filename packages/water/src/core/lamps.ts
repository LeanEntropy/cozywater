import { Color, type PointLight, Vector3 } from "three";

// Keep uniform references stable when the light moves or its parent rotates.
export function lampInputs(lights: readonly PointLight[] = []) {
  return lights.map((light) => {
    const position = new Vector3();
    const radiance = new Color(0);
    return {
      position,
      radiance,
      update() {
        light.getWorldPosition(position);
        let visible = light.visible;
        for (let p = light.parent; p && visible; p = p.parent) visible = p.visible;
        radiance.copy(light.color).multiplyScalar(visible ? Math.max(0, light.intensity) : 0);
      },
    };
  });
}
