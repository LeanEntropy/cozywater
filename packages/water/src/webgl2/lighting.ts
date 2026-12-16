import * as T from "three";
import type { WaterEnv } from "./waterMaterial.js";

// Resolve world-space sun position (including parent transforms) before the
// host render. Keep all radiance in linear space until the final output pass.
export function sceneLighting(scene: T.Scene): WaterEnv {
  const sky =
    scene.background instanceof T.Color ? scene.background : new T.Color(0.42, 0.64, 0.85);
  const fog = scene.fog;
  const env: WaterEnv = {
    sunDir: new T.Vector3(0, 1, 0),
    sunColor: new T.Color(0),
    bodyLight: new T.Color(0),
    skyZenith: sky.clone(),
    skyHorizon: fog?.color.clone() ?? sky.clone(),
    fogColor: fog?.color.clone() ?? sky.clone(),
    fogDensity:
      fog instanceof T.FogExp2
        ? fog.density
        : fog instanceof T.Fog
          ? 1.65 / Math.max(1, fog.far)
          : 0,
  };
  let brightest = -1,
    hemi = 0,
    lit = false;
  const c = new T.Color();
  scene.traverseVisible((light) => {
    if (light instanceof T.DirectionalLight) {
      if (light.intensity > brightest) {
        brightest = light.intensity;
        light
          .getWorldPosition(env.sunDir)
          .sub(light.target.getWorldPosition(new T.Vector3()))
          .normalize();
        env.sunColor.copy(light.color).multiplyScalar(light.intensity);
      }
    } else if (light instanceof T.HemisphereLight) {
      env.bodyLight.add(
        c
          .copy(light.color)
          .lerp(light.groundColor, 0.25)
          .multiplyScalar(light.intensity / Math.PI),
      );
      if (light.intensity > hemi) {
        hemi = light.intensity;
        env.skyZenith.copy(light.color).multiplyScalar(hemi / Math.PI);
      }
      lit = true;
    } else if (light instanceof T.AmbientLight) {
      env.bodyLight.add(c.copy(light.color).multiplyScalar(light.intensity / Math.PI));
      lit = true;
    }
  });
  if (!lit && brightest < 0) env.bodyLight.setScalar(1);
  env.bodyLight.add(c.copy(env.sunColor).multiplyScalar(Math.max(0, env.sunDir.y) / Math.PI));
  return env;
}
