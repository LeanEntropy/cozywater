import * as T from "three";
import {
  FOAM_HOLD,
  FOAM_KEEP,
  FOAM_LIFE,
  FOAM_REST,
  FOAM_WINDOW,
  FoamClock,
  type FoamStep,
} from "../core/foamMap.js";
import type { WaterPoint } from "../core/interactive.js";
import { SURF_HEIGHT } from "../core/surf.js";
import { MAP_DEPTH_RANGE } from "../core/waterMap.js";
import { MAP_SAMPLE_GLSL } from "../shaders/surface.glsl.js";
import { shoreline } from "./swash.js";

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
// TSL twin: tsl/foamMap.ts.
const solve = /* glsl */ `
#define CW_CONTROLS 1
${MAP_SAMPLE_GLSL}
${shoreline}
uniform sampler2D previousFoam;
uniform vec4 foamStep; // centre x, z, dt, cycles per second
uniform vec3 foamFrom; // previous centre x, z, 1 to seed
void main(){
 vec2 size=vec2(textureSize(previousFoam,0));
 vec2 p=foamStep.xy+(gl_FragCoord.xy/size-.5)*${f(FOAM_WINDOW)};
 vec2 uv=(p-shoreRect.xy)*shoreRect.zw;
 gl_FragColor=vec4(0.);
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return;
 vec4 bank=bankSample(uv);
 float sd=bank.x,reach=shoreCycle.y,run=shoreCycle.w;
 if(sd>=reach||sd<-1.6*run-.3)return;
 float depth=mapSample(p).r*${MAP_DEPTH_RANGE}.;
 vec2 sea=bank.yz/max(.2,length(bank.yz));
 vec3 c=surfClock(p);
 float height=${SURF_HEIGHT}*SURF_AMP*shoreStrength;
 vec3 crest=surfFoam(p,sd,depth,bank.w,height,reach,c);
 float n=floor(crest.z),g=crest.z-n;
 // The sheet: the newest bore over this point sets its speed and its new foam.
 float inland=max(0.,-sd),speed=0.,wet=step(0.,sd),born=0.,next=0.;
 for(int j=2;j>=0;j--){
   float age=g+float(j);
   float energy=boreEnergy(n-float(j),c,bank.w);
   vec3 bf=boreFront(age,energy,run);
   float ins=bf.x-inland;
   float over=sd>=0.?1.:smoothstep(-.05,.12,ins)*step(1e-4,bf.x);
   speed=mix(speed,boreSpeed(age,energy,run,bf.z)*foamStep.w,over);
   wet=max(wet,over);
   next=max(next,step(age,bf.z)*smoothstep(-.8,-.3,ins));
   born=max(born,over*smoothstep(-.3,0.,-sd)*(1.-smoothstep(.06,.34,ins))*runFoam(age,bf.z));
 }
 // Offshore the water only sways under each wave: forward below the crest, back in the trough.
 float sway=0.;
 if(sd>0.)sway=surfWave(p,sd,depth,bank.w,height,reach).x*sqrt(9.81/max(.06,depth));
 vec2 move=-sea*clamp(mix(speed,sway,smoothstep(0.,4.5,sd)),-2.5,2.5)*foamStep.z;
 float fresh=max(crest.x*step(0.,sd),born);
 vec4 was=vec4(0.,crest.y*.45*step(0.,sd)+.22*wet*step(sd,0.),0.,0.);
 vec2 from=(p-move-foamFrom.xy)/${f(FOAM_WINDOW)}+.5;
 if(foamFrom.z<.5&&all(greaterThan(from,vec2(0.)))&&all(lessThan(from,vec2(1.))))
{
   was=textureLod(previousFoam,from,0.);
   // The lace hangs together up and down the beach, so it is never squeezed into streaks.
   vec2 pull=sea*${f(FOAM_HOLD.reach / FOAM_WINDOW)};
   vec2 below=textureLod(previousFoam,from+pull,0.).ba;
   vec2 around=(below+textureLod(previousFoam,from-pull,0.).ba)*.5;
   // Bare sand just ahead of an uprush takes over the offset of the water about to cover it.
   next*=1.-wet;
   was.ba=mix(mix(around,below,next),was.ba,exp(-foamStep.z*mix(${f(FOAM_HOLD.rate)},${f(FOAM_HOLD.ahead)},next)));
 }
 float left=was.r*exp(-foamStep.z/${f(FOAM_LIFE.fresh)});
 float residue=was.g*exp(-foamStep.z/mix(${f(FOAM_LIFE.stranded)},${f(FOAM_LIFE.residue)},wet));
 residue=min(1.,residue+${f(FOAM_KEEP)}*(was.r-left));
 float shown=smoothstep(.02,.2,left+residue);
 vec2 carried=(was.ba+move)*exp(-foamStep.z/mix(${f(FOAM_REST[1])},${f(FOAM_REST[0])},shown));
 gl_FragColor=vec4(max(left,fresh),residue,carried);
}
`;

/** The carried foam of one body of water: a ping-pong pass like the interactive ripples. */
export class FoamMap {
  readonly clock: FoamClock;
  private read: T.WebGLRenderTarget;
  private write: T.WebGLRenderTarget;
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  private readonly previous = { value: null as T.Texture | null };
  private readonly step = { value: new T.Vector4() };
  private readonly from = { value: new T.Vector3() };
  private readonly cycle = { value: new T.Vector4() };
  constructor(
    resolution: number,
    private readonly inputs: Record<string, T.IUniform>,
  ) {
    this.clock = new FoamClock(resolution);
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
    const material = new T.ShaderMaterial({
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader: solve,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...inputs,
        previousFoam: this.previous,
        foamStep: this.step,
        foamFrom: this.from,
        shoreCycle: this.cycle,
        // The pass writes the map, so it must not bind it.
        tFoamMap: { value: null },
      },
    });
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
    this.quad.frustumCulled = false;
  }
  /** Advance to the waves of this frame and publish the map at `weight`. */
  update(renderer: T.WebGLRenderer, dt: number, focus: WaterPoint, cycles: number, weight: number) {
    const { tFoamMap, foamRect } = this.inputs as {
      tFoamMap: T.IUniform<T.Texture | null>;
      foamRect: T.IUniform<T.Vector4>;
    };
    foamRect.value.w = weight;
    if (!(weight > 0)) {
      this.clock.reset();
      return;
    }
    const target = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace(),
      mip = renderer.getActiveMipmapLevel();
    const xr = renderer.xr.enabled;
    try {
      renderer.xr.enabled = false;
      this.clock.advance(dt, focus, cycles, (s) => this.draw(renderer, s));
    } finally {
      renderer.setRenderTarget(target, face, mip);
      renderer.xr.enabled = xr;
    }
    tFoamMap.value = this.read.texture;
  }
  private draw(renderer: T.WebGLRenderer, s: FoamStep) {
    if (!this.previous.value) renderer.initRenderTarget(this.read);
    this.previous.value = this.read.texture;
    this.step.value.set(s.x, s.z, s.dt, s.rate);
    this.from.value.set(s.fromX, s.fromZ, s.seed ? 1 : 0);
    this.cycle.value.copy(this.inputs.shoreCycle?.value);
    this.cycle.value.x = s.cycles;
    renderer.setRenderTarget(this.write);
    renderer.render(this.quad, this.camera);
    [this.read, this.write] = [this.write, this.read];
    this.inputs.foamRect?.value.set(s.x, s.z, 1 / FOAM_WINDOW, this.inputs.foamRect.value.w);
  }
  dispose() {
    this.read.dispose();
    this.write.dispose();
    this.quad.material.dispose();
    this.quad.geometry.dispose();
    if (this.inputs.foamRect) this.inputs.foamRect.value.w = 0;
    if (this.inputs.tFoamMap) this.inputs.tFoamMap.value = null;
  }
}
