import * as T from "three";
import { capacity, type PatchInputs, type PatchStep } from "../core/interactive.js";
import { width } from "../core/rippleSamples.js";
import type { MapRect } from "../core/waterMap.js";

// RG = displacement and velocity per tick, BA = gradient for the surface.
// A solid has zero displacement and velocity sentinel 2, outside the
// solver range. Mirroring the centre at a solid gives zero normal flux.
const solve = /* glsl */ `
uniform sampler2D previousField, shore;
uniform vec4 bounds;
uniform vec2 centre, shift;
uniform float cell, courant2;
uniform int count, solids;
uniform vec4 sources[${capacity * 3}], obstacles[${capacity}];
vec2 state(ivec2 p){
 if(any(lessThan(p,ivec2(0)))||any(greaterThanEqual(p,textureSize(previousField,0))))return vec2(0.);
 return texelFetch(previousField,p,0).rg;
}
float heightAt(ivec2 p,float h){
 vec2 s=state(p);
 return s.y>1.?h:s.x;
}
void main(){
 vec2 offset=gl_FragCoord.xy-vec2(textureSize(previousField,0))*.5;
 vec2 world=centre+offset*cell;
 vec2 uv=(world-bounds.xy)/bounds.zw;
 bool solid=all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)))&&textureLod(shore,uv,0.).r<.125;
 for(int i=0;i<solids;i++){
   vec3 o=obstacles[i].xyz;
   vec2 d=world-o.xy;
   solid=solid||dot(d,d)<=o.z*o.z;
 }
 if(solid){gl_FragColor=vec4(0.,2.,0.,0.);return;}
 ivec2 p=ivec2(gl_FragCoord.xy)+ivec2(shift);
 vec2 s=state(p);
 float h=s.x;
 float l=heightAt(p-ivec2(1,0),h),r=heightAt(p+ivec2(1,0),h);
 float b=heightAt(p-ivec2(0,1),h),t=heightAt(p+ivec2(0,1),h);
 float lap=(l+r+b+t)-4.*h;
 float edge=smoothstep(.78,1.,length(offset)*2./float(textureSize(previousField,0).x));
 float v=((s.y>1.?0.:s.y)+courant2*lap)*(.985-.35*edge);
 float impulse=0.;
 for(int i=0;i<count;i++){
   vec4 src=sources[i];
   vec2 d=(world-src.xy)/src.z;
   float k=max(0.,1.-dot(d,d));
   impulse+=src.w*k*k;
 }
 v=clamp(v,-.25,.25);
 // A little diffusion damps short wavelengths first, widening outgoing fronts.
 h=clamp((h+.013*lap+v+impulse)*(.999-.2*edge),-.45,.45);
 gl_FragColor=vec4(h,v,vec2(r-l,t-b)*(.5/cell));
}
`;

export class InteractiveField {
  private readonly uniforms;
  private read: T.WebGLRenderTarget;
  private write: T.WebGLRenderTarget;
  // Reversed-depth renderers update the projection even for a clip-space pass.
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  readonly surface = {
    cwPatch: { value: null as T.Texture | null },
    cwRect: { value: new T.Vector3() },
  };
  constructor(
    readonly inputs: PatchInputs,
    rect: MapRect,
    shore: T.IUniform,
  ) {
    const { resolution, cell, courant2 } = inputs.grid;
    const target = () =>
      new T.WebGLRenderTarget(resolution, resolution, {
        type: T.HalfFloatType,
        depthBuffer: false,
        generateMipmaps: false,
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
      });
    this.read = target();
    this.write = target();
    this.uniforms = {
      previousField: { value: null as T.Texture | null },
      shore,
      bounds: { value: new T.Vector4(rect.x0, rect.z0, rect.sizeX, rect.sizeZ) },
      centre: { value: new T.Vector2() },
      shift: { value: new T.Vector2() },
      cell: { value: cell },
      courant2: { value: courant2 },
      sources: { value: new Float32Array(0) as Float32Array },
      obstacles: { value: new Float32Array(0) as Float32Array },
      count: { value: 0 },
      solids: { value: 0 },
    };
    const material = new T.ShaderMaterial({
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader: solve,
      depthTest: false,
      depthWrite: false,
      uniforms: this.uniforms,
    });
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
    this.quad.frustumCulled = false;
  }
  update(renderer: T.WebGLRenderer, dt: number) {
    const target = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace(),
      mip = renderer.getActiveMipmapLevel();
    const xr = renderer.xr.enabled;
    try {
      renderer.xr.enabled = false;
      this.inputs.advance(dt, (s) => this.draw(renderer, s));
      // A sub-tick update may collect a skipped transfer without drawing.
      // Let presentation submit the copy instead of flushing mid-frame.
      void this.inputs.samples?.request((offset) => {
        renderer.setRenderTarget(this.read);
        return this.readCentre(renderer.getContext() as WebGL2RenderingContext, offset);
      });
    } finally {
      renderer.setRenderTarget(target, face, mip);
      renderer.xr.enabled = xr;
    }
  }
  private cancelRead?: () => void;
  private async readCentre(gl: WebGL2RenderingContext, offset: number) {
    const data = new Uint16Array(width * width * 4);
    const buffer = gl.createBuffer();
    if (!buffer) throw Error("No pixel buffer");
    let fence: WebGLSync | null = null;
    try {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, data.byteLength, gl.STREAM_READ);
      gl.readPixels(offset, offset, width, width, gl.RGBA, gl.HALF_FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!fence) throw Error("No read fence");
      const sync = fence;
      await new Promise<void>((resolve, reject) => {
        const poll = () => {
          const status = gl.clientWaitSync(sync, 0, 0);
          if (status === gl.TIMEOUT_EXPIRED) id = requestAnimationFrame(poll);
          else if (status === gl.WAIT_FAILED) reject(Error("Read fence failed"));
          else resolve();
        };
        let id = requestAnimationFrame(poll);
        this.cancelRead = () => {
          cancelAnimationFrame(id);
          reject(Error("Patch disposed"));
        };
      });
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data);
      return data;
    } finally {
      delete this.cancelRead;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteSync(fence);
      gl.deleteBuffer(buffer);
    }
  }
  private draw(renderer: T.WebGLRenderer, s: PatchStep) {
    const mat = this.quad.material;
    const u = this.uniforms;
    if (!this.surface.cwPatch.value) renderer.initRenderTarget(this.read);
    u.previousField.value = this.read.texture;
    u.centre.value.set(s.x, s.z);
    u.shift.value.set(s.shiftX, s.shiftZ);
    u.sources.value = s.sources;
    u.obstacles.value = s.obstacles;
    u.count.value = s.count;
    u.solids.value = s.solids;
    mat.uniformsNeedUpdate = true;
    renderer.setRenderTarget(this.write);
    renderer.render(this.quad, this.camera);
    [this.read, this.write] = [this.write, this.read];
    this.surface.cwPatch.value = this.read.texture;
    this.surface.cwRect.value.set(s.x, s.z, 1 / this.inputs.grid.size);
  }
  dispose() {
    this.inputs.samples?.dispose();
    this.cancelRead?.();
    this.read.dispose();
    this.write.dispose();
    this.quad.material.dispose();
    this.quad.geometry.dispose();
  }
}
