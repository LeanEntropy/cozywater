import * as T from "three";
import { FOAM_TEXELS, FoamGeometry, foamBlending, foamSampling } from "../core/foamGeometry.js";
import type { FoamRibbons } from "../core/foamTrail.js";
import { FOAM_TRAIL_FRAGMENT, FOAM_TRAIL_VERTEX } from "../shaders/foamTrail.glsl.js";

/** Keeps a map, and the code that reads it, only while a source asks for a foam trail. */
export function drawFoamTrail(
  renderer: T.WebGLRenderer,
  ribbons: FoamRibbons | undefined,
  old: FoamTrailMap | undefined,
  surface: { setFoamTrail(map?: FoamTrailMap): void },
) {
  let map = old;
  if (ribbons !== old?.geometry.ribbons) {
    old?.dispose();
    map = ribbons && new FoamTrailMap(ribbons);
    surface.setFoamTrail(map);
  }
  map?.render(renderer);
  return map;
}

/** Draws the foam ribbons (core/foamTrail.ts) from above into a map for the surface.
 * TSL twin: tsl/foamTrail.ts. */
export class FoamTrailMap {
  readonly target = new T.WebGLRenderTarget(FOAM_TEXELS, FOAM_TEXELS, foamSampling);
  readonly geometry: FoamGeometry;
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: T.ShaderMaterial;
  private readonly clear = new T.Color();
  constructor(ribbons: FoamRibbons) {
    this.target.texture.name = "foam-trail";
    this.geometry = new FoamGeometry(ribbons);
    this.material = new T.ShaderMaterial({
      ...foamBlending,
      vertexShader: FOAM_TRAIL_VERTEX,
      fragmentShader: FOAM_TRAIL_FRAGMENT,
      uniforms: { uWindow: { value: this.geometry.window } },
    });
    const mesh = new T.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }
  render(renderer: T.WebGLRenderer) {
    if (!this.geometry.refresh()) return;
    const target = renderer.getRenderTarget(),
      alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(target);
    renderer.setClearColor(this.clear, alpha);
  }
  dispose() {
    this.target.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
