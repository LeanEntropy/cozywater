import * as T from "three";
import type { MovingLevel } from "../core/movingLevel.js";
import { MAP_DEPTH_RANGE } from "../core/waterMap.js";

// Row for row the same samples as the baked maps, so no filtering takes place here.
// TSL twin: tsl/levelMaps.ts. CPU twin: MovingLevel.shoreAt and LiveMapCPU.
const compose = /* glsl */ `
precision highp float;
uniform highp sampler2D bed;
uniform sampler2D base,low,high;
uniform float level,blend;
layout(location=0) out vec4 depthMap;
layout(location=1) out vec4 shoreMap;
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);
 float depth=texelFetch(bed,p,0).r+level;
 depthMap=vec4(clamp(depth/${MAP_DEPTH_RANGE}.,0.,1.),texelFetch(base,p,0).gba);
 shoreMap=mix(texelFetch(low,p,0),texelFetch(high,p,0),blend);
}
`;

/** The depth and shore maps at the level of the frame, drawn again only when it changes. */
export class LevelMaps {
  private readonly uniforms = {
    bed: { value: null as T.Texture | null },
    base: { value: null as T.Texture | null },
    low: { value: null as T.Texture | null },
    high: { value: null as T.Texture | null },
    level: { value: 0 },
    blend: { value: 0 },
  };
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      glslVersion: T.GLSL3,
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader: compose,
      depthTest: false,
      depthWrite: false,
      uniforms: this.uniforms,
    }),
  );
  private target: T.WebGLRenderTarget | undefined;
  private revision = -1;
  /** A restored context starts with empty maps. */
  private context: object | undefined;
  constructor(
    private readonly surface: Record<string, T.IUniform>,
    private readonly moving: MovingLevel,
  ) {
    this.quad.frustumCulled = false;
  }
  update(renderer: T.WebGLRenderer, base: T.Texture) {
    const { moving, uniforms: u, surface } = this;
    const { low, high, ground } = moving;
    if (!low || !high || !ground) return;
    if (this.revision === moving.revision && this.context === renderer.properties) return;
    this.revision = moving.revision;
    this.context = renderer.properties;
    const map = this.resize(renderer, ground.texture.image);
    u.bed.value = ground.texture;
    u.base.value = base;
    u.low.value = low.texture;
    u.high.value = high.texture;
    u.level.value = moving.level;
    u.blend.value = moving.blend;
    const previous = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace(),
      mip = renderer.getActiveMipmapLevel(),
      xr = renderer.xr.enabled;
    try {
      renderer.xr.enabled = false;
      renderer.setRenderTarget(map);
      renderer.render(this.quad, this.camera);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
      renderer.xr.enabled = xr;
    }
    const [depth, shore] = map.textures;
    if (!depth || !shore) return;
    // The contact rings read the direction of the shore on the CPU.
    shore.userData.shore = low.texture;
    if (surface.tMap) surface.tMap.value = depth;
    if (surface.tShore) surface.tShore.value = shore;
  }
  private resize(renderer: T.WebGLRenderer, { width, height }: { width: number; height: number }) {
    if (this.target?.width === width && this.target.height === height) return this.target;
    this.target?.dispose();
    const half =
      renderer.extensions.has("EXT_color_buffer_float") ||
      renderer.extensions.has("EXT_color_buffer_half_float");
    this.target = new T.WebGLRenderTarget(width, height, {
      count: 2,
      // Without half floats a slow move shows in steps of 3 cm of depth.
      type: half ? T.HalfFloatType : T.UnsignedByteType,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
    });
    return this.target;
  }
  dispose() {
    this.target?.dispose();
    this.quad.material.dispose();
    this.quad.geometry.dispose();
  }
}
