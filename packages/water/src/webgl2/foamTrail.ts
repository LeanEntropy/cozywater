import * as T from "three";
import type { FoamFleet } from "../core/foamFleet.js";
import { FoamSheet, foamBlending, foamSampling } from "../core/foamGeometry.js";
import { FOAM_TRAIL_FRAGMENT, FOAM_TRAIL_VERTEX } from "../shaders/foamTrail.glsl.js";

/** Keeps a map, and the code that reads it, only while a source asks for a foam trail. */
export function drawFoamTrail(
  renderer: T.WebGLRenderer,
  fleet: FoamFleet | undefined,
  old: FoamTrailMap | undefined,
  surface: { setFoamTrail(map?: FoamTrailMap): void },
) {
  let map = old;
  if (fleet !== old?.sheet.fleet) {
    old?.dispose();
    map = fleet && new FoamTrailMap(fleet);
    surface.setFoamTrail(map);
  }
  map?.render(renderer);
  return map;
}

/** Draws the foam ribbons (core/foamTrail.ts) from above into a map for the surface.
 * TSL twin: tsl/foamTrail.ts. */
export class FoamTrailMap {
  readonly target: T.WebGLRenderTarget;
  readonly sheet: FoamSheet;
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: T.ShaderMaterial;
  private readonly clear = new T.Color();
  constructor(fleet: FoamFleet) {
    this.target = new T.WebGLRenderTarget(fleet.texels, fleet.texels, foamSampling);
    this.target.texture.name = "foam-trail";
    const window = { value: null as T.Vector4 | null };
    this.material = new T.ShaderMaterial({
      ...foamBlending,
      vertexShader: FOAM_TRAIL_VERTEX,
      fragmentShader: FOAM_TRAIL_FRAGMENT,
      uniforms: { uWindow: window },
    });
    this.sheet = new FoamSheet(fleet, this.material);
    window.value = this.sheet.window;
  }
  render(renderer: T.WebGLRenderer) {
    const { texels } = this.sheet.fleet;
    this.target.setSize(texels, texels);
    if (!this.sheet.refresh()) return;
    const target = renderer.getRenderTarget(),
      alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(this.sheet, this.camera);
    renderer.setRenderTarget(target);
    renderer.setClearColor(this.clear, alpha);
  }
  dispose() {
    this.target.dispose();
    this.sheet.dispose();
    this.material.dispose();
  }
}
