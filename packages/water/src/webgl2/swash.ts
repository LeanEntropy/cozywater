import * as T from "three";
import { LACE_TILES } from "../core/foamMap.js";
import { SURF_BREAK, SURF_DRAIN, SURF_S0 } from "../core/surf.js";
import type { MapRect } from "../core/waterMap.js";
import { createContacts } from "./contacts.js";
import { inject } from "./hooks.js";

const glsl = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
// GLSL twin of core/surf.ts. Needs shoreCycle and, with CW_CONTROLS, cwWave and cwFilm.
export const surfGLSL = /* glsl */ `
#ifdef CW_CONTROLS
#define SURF_RATE cwWave.x
#define SURF_INCIDENCE cwWave.y
#define SURF_VARIATION cwWave.z
#define SURF_AMP cwWave.w
#define SURF_CROWD cwFilm.z
#else
#define SURF_RATE .74
#define SURF_INCIDENCE 1.
#define SURF_VARIATION 1.
#define SURF_AMP 1.
#define SURF_CROWD .625
#endif
// x: arrival clock at the waterline (cycles), y: spatial set phase, z: patch noise
vec3 surfClock(vec2 p){
 float patchNoise=sin(dot(p,vec2(.213,-.161))+.7*sin(dot(p,vec2(.155,.31))));
 float along=.4*(dot(p,vec2(.037,.053))+.12*patchNoise);
 float setPhase=dot(p,vec2(.29,.19))+patchNoise;
 return vec3(shoreCycle.x+along*SURF_INCIDENCE+.2*SURF_VARIATION*sin(SURF_RATE*shoreCycle.x+setPhase),setPhase,patchNoise);
}
float boreEnergy(float n,vec3 c,float exposure){
 float group=.8+.27*sin(SURF_RATE*n+c.y-1.1)+.08*c.z;
 float single=.8+.4*fract(n*.618034);
 return (1.+SURF_VARIATION*(group*single-1.))*(1.+.19*exposure);
}
// Travelling crests: x height (m), y gradient along the seaward direction, z whitewater, w near.
vec4 surfWave(vec2 p,float sd,float depth,float exposure,float height,float reach){
 float shoal=1.-smoothstep(0.,reach,sd);
 if(height<=0.||shoal<=0.||depth<=0.)return vec4(0.);
 vec3 c=surfClock(p);
 float root=sqrt(max(0.,sd)+${glsl(SURF_S0)});
 float psi=c.x+SURF_CROWD*(root-${glsl(Math.sqrt(SURF_S0))});
 float n=floor(psi),g=psi-n;
 float a=boreEnergy(n,c,exposure),b=boreEnergy(n+1.,c,exposure);
 float local=a+(b-a)*g;
 float raw=height*shoal*local*.7;
 float cap=${glsl(SURF_BREAK)}*depth;
 float breaking=smoothstep(.4,.9,raw/cap);
 float scale=min(1.,cap/max(1e-5,raw));
 float front=.5-.36*breaking;
 float profile,rise;
 if(g<1.-front){
  float u=1.-g/(1.-front);
  profile=a*u*u*(3.-2.*u); rise=-6.*a*u*(1.-u)/(1.-front);
 }else{
  float u=(g-1.+front)/front;
  profile=b*u*u*(3.-2.*u); rise=6.*b*u*(1.-u)/front;
 }
 float amp=height*shoal*scale;
 float tail=max(0.,1.-g/.6);
 float foam=breaking*min(1.,.75*(smoothstep(1.-front*.7,1.,g)*b+tail*tail*a));
 return vec4(amp*(profile-.5*local),amp*rise*SURF_CROWD/(2.*root),foam,shoal*local);
}
// Where crests break (core/foamMap.ts): x new foam on the crest, y what the last one left there.
// z: crest phase, floor = the newest crest that passed, fract = cycles since.
vec3 surfFoam(vec2 p,float sd,float depth,float exposure,float height,float reach,vec3 c){
 float psi=c.x+SURF_CROWD*(sqrt(max(0.,sd)+${glsl(SURF_S0)})-${glsl(Math.sqrt(SURF_S0))});
 float shoal=1.-smoothstep(0.,reach,sd);
 float n=floor(psi),g=psi-n;
 float a=boreEnergy(n,c,exposure),b=boreEnergy(n+1.,c,exposure);
 float breaking=smoothstep(.4,.9,height*shoal*mix(a,b,g)*.7/max(1e-5,${glsl(SURF_BREAK)}*depth));
 float front=.5-.36*breaking;
 // The lip spills down the face. Just behind the crest the source dies and the residue is left.
 float lip=smoothstep(1.-front*.6,1.,g)*b+(1.-smoothstep(0.,.1,g))*a;
 return vec3(breaking*min(1.,lip),breaking*a*exp(-1.3*g),psi);
}
// The run-up of a bore that reached the waterline age cycles ago: x front, y mark, z peak age.
vec3 boreFront(float age,float energy,float run){
 float reach=run*energy;
 float peak=2.*reach*SURF_CROWD/${glsl(2 * Math.sqrt(SURF_S0))};
 if(reach<=0.||age<0.)return vec3(0.,0.,peak);
 if(age<peak){float u=1.-age/peak; float f=reach*(1.-u*u); return vec3(f,f,peak);}
 float u=(age-peak)/(${glsl(SURF_DRAIN)}*peak);
 return vec3(u<1.?reach*(1.-u*u):0.,reach,peak);
}
// Speed of the front in metres inland per cycle (the slope of boreFront over age).
float boreSpeed(float age,float energy,float run,float peak){
 float reach=run*energy,drain=${glsl(SURF_DRAIN)}*peak;
 if(reach<=0.||age<0.)return 0.;
 if(age<peak)return 2.*reach*(1.-age/peak)/peak;
 float u=(age-peak)/drain;
 return u<1.?-2.*reach*u/drain:0.;
}
// Foam churned up by the front: from nothing at the arrival, then only fading.
float boreFoam(float age,float peak){
 float p=max(peak,1e-4);
 return smoothstep(0.,.3*p,age)*(1.-.55*min(1.,age/p))*(1.-clamp((age-p)/(${glsl(SURF_DRAIN)}*p),0.,1.));
}
// New foam at a running front while the carried foam map is on. The crest delivers its own foam to
// the waterline, so the front starts white there, and stops making foam as it slows to the turn.
float runFoam(float age,float peak){
 float u=age/max(peak,1e-4);
 return age<0.?0.:(1.-.7*min(1.,u))*(1.-smoothstep(.6,1.05,u));
}
`;
export const shoreline = `
uniform sampler2D tShore,tLace;
uniform vec4 shoreRect,shoreCycle;
uniform vec3 shoreLight;
uniform vec3 uSunDir,uSunColor; // towards the sun or moon, linear radiance
uniform float shoreStrength;
uniform sampler2D tFoamMap;
uniform vec4 foamRect; // centre x, centre z, 1/size, how much of the wash the map draws
#ifdef CW_CONTROLS
uniform vec4 cwWave,cwFilm;
uniform vec3 cwSheet;
#endif
${surfGLSL}
// Both surfaces converge on the same scattering colour at the waterline.
vec3 swashBody(vec3 shallow){
#ifdef CW_CONTROLS
 if(cwFilm.w>0.)return cwSheet*shoreLight;
#endif
 return shallow*shoreLight*vec3(.55,1.28,1.08)*.33;
}
vec4 bankSample(vec2 uv){
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec4(28.,0.,0.,0.);
 vec4 m=texture2D(tShore,uv); return vec4(m.r*32.-4.,m.gba*2.-1.);
}
// The carried foam at a point: density fresh, residue, carried offset (m). w beyond the map.
vec4 carriedFoam(vec2 p,out float known){
 vec2 d=(p-foamRect.xy)*foamRect.z;
 known=1.-smoothstep(.42,.49,max(abs(d.x),abs(d.y)));
 return known>0.?textureLod(tFoamMap,d+.5,0.):vec4(0.);
}
// Foam covering the share d of the surface: x opacity, y shade. Dense foam is a pierced sheet,
// thin foam a web of strands with soft edges. The shade is thicker foam brighter than its thin
// edges, and a slight relief lit from the sun's side.
vec2 foamLace(sampler2D lace,vec2 at,vec2 dx,vec2 dy,float d){
 const mat2 turn=mat2(.8,.6,-.6,.8);
 float wide=length(dx)+1e-6,tall=length(dy)+1e-6;
 float lod=log2(256.*sqrt(wide*tall));
 float strands=textureLod(lace,at/${glsl(LACE_TILES[0])},lod-(${glsl(Math.log2(LACE_TILES[0]))})).a;
 float web=textureLod(lace,turn*at/${glsl(LACE_TILES[1])},lod-(${glsl(Math.log2(LACE_TILES[1]))})).a;
 // The strands only wear down so far. From there they fade as a whole, still joined.
 float h=(strands*.6+web*.4-.5)*1.3+.24+.67*d-.5;
 // Where a pixel spans many holes the threshold widens into plain coverage.
 float blur=smoothstep(.02,.35,max(wide,tall));
 float body=smoothstep(mix(-.05,-.4,blur),mix(.28,.62,blur),h);
 vec2 sun=normalize(uSunDir.xz+1e-5);
 float rise=strands-textureLod(lace,(at+sun*.018)/${glsl(LACE_TILES[0])},lod-(${glsl(Math.log2(LACE_TILES[0]))})).a;
 return vec2(body*(.95*smoothstep(0.,.75,d)),
             .84+.16*body+clamp(rise*.5,-.14,.14)*(1.-blur));
}
// Light on the foam: the sky from above and the sun, which still reaches its rough bubbles when
// it stands low.
vec3 foamLight(float open){
 return shoreLight*.84+uSunColor*open*(.075+.2*max(0.,uSunDir.y))*smoothstep(-.02,.06,uSunDir.y);
}
vec2 arrival(vec2 p,float exposure){
 vec3 c=surfClock(p);
 return vec2(c.x,boreEnergy(floor(c.x),c,exposure));
}
`;
export function createShore(rect: MapRect) {
  const shoreUniforms = {
    tShore: { value: null as T.DataTexture | null },
    tLace: { value: null as T.Texture | null },
    shoreRect: { value: new T.Vector4(rect.x0, rect.z0, 1 / rect.sizeX, 1 / rect.sizeZ) },
    shoreCycle: { value: new T.Vector4() }, // cycles, reach, shelf depth, run
    shoreStrength: { value: 1 },
    shoreLight: { value: new T.Color() },
    tFoamMap: { value: null as T.Texture | null },
    foamRect: { value: new T.Vector4(0, 0, 1, 0) },
  };
  // Composite over the lit bottom before fog. No colour copy or duplicate geometry.
  const filmUniforms: Record<string, T.IUniform> = {};
  function bankFilm(shader: T.WebGLProgramParametersWithUniforms, world = false) {
    Object.assign(shader.uniforms, shoreUniforms, filmUniforms);
    shader.vertexShader =
      "varying vec3 shorePoint;\n" +
      inject(
        shader.vertexShader,
        "#include <begin_vertex>",
        `
 #include <begin_vertex>
 ${world ? "shorePoint=(modelMatrix*vec4(transformed,1.)).xyz;" : "shorePoint=position;"}
 `,
      );
    shader.fragmentShader =
      shoreline +
      `
 varying vec3 shorePoint;
 uniform sampler2D tRipple;
 uniform vec3 uShallow,uSkyHorizon,uSkyZenith;
 uniform float uGlitter,uMapOn;
 uniform vec4 uMapRect;
 uniform sampler2D tMap;
 ` +
      inject(
        shader.fragmentShader,
        "#include <opaque_fragment>",
        `
#ifdef CW_CONTROLS
 vec3 relativePoint=shorePoint-vec3(0.,cwFilm.x,0.);
 #define shorePoint relativePoint
#endif
 // World slope, independent of camera angle and material normal maps.
 vec3 face=cross(dFdx(shorePoint),dFdy(shorePoint));
 float flatness=smoothstep(.82,.995,abs(face.y)/max(length(face),1e-10));
 if(shorePoint.y>-.35 && shorePoint.y<.09){
   vec2 p=shorePoint.xz;
   vec4 bank=bankSample((p-shoreRect.xy)*shoreRect.zw);
   // Anchor the wedge to the rendered mesh even between distance samples.
   float height=max(0.,shorePoint.y);
   // Limit vertical rise in metres, even if the SDF misses a steep face.
   float amplitude=1.;
#ifdef CW_CONTROLS
   amplitude=cwWave.w;
#endif
   float limit=min(.085,.041*amplitude*shoreStrength)*flatness;
   float dry=max(max(0.,-bank.x)*smoothstep(0.,.025,height),
                 height*shoreCycle.w/max(.0001,limit));
   vec3 eye=cameraPosition-shorePoint;
#ifdef CW_CONTROLS
   eye.y-=cwFilm.x;
   if(shoreCycle.w<=0.)dry=99.;
#endif
   float fade=smoothstep(-.35,-.15,shorePoint.y)*(1.-smoothstep(36.,84.,length(eye)));
   if(dry<1.55 && fade>0. && height<limit && shoreCycle.w>0.){
     // The last three bores that reached the waterline here, oldest first, so a newer bore
     // knows the backwash it runs over. Their fronts follow core/surf.ts boreFront.
     vec3 clockAt=surfClock(p);
     float n0=floor(clockAt.x),a0=clockAt.x-n0;
     vec2 rip=texture2D(tRipple,p/4.5+shoreCycle.x*vec2(.16,-.23)).rg*2.-1.;
     vec2 fleck=texture2D(tLace,p/2.8).rg;
     float lacy=.89+.24*fleck.g+.09*fleck.r;
     float under=max(0.,-shorePoint.y)*6.;
     float surf=smoothstep(.6,1.1,shoreCycle.w);
     // The foam line lies on real metres: the depth wedge of a flat beach would smear it wide.
     float wet=max(0.,bank.x);
     vec2 dpx=dFdx(p),dpy=dFdy(p);
     vec2 bubblesAt=p/.94+rip*.013;
     // The sheet floods a flat foot of the beach at once. Foam has to travel every metre of it.
     float shore=max(0.,-bank.x),far=max(dry,shore);
     float carry=foamRect.w,ahead=0.;
     float cover=0.,damp=0.,thickness=0.,lace=0.,older=-1.,inside=-1.;
     for(int j=2;j>=0;j--){
       float age=a0+float(j);
       float energy=boreEnergy(n0-float(j),clockAt,bank.w);
       vec3 bf=boreFront(age,energy,shoreCycle.w);
       float ins=bf.x*lacy-dry+under;
       float live=step(1e-4,bf.x)+step(1e-4,under);
       float c=smoothstep(0.,.065,ins)*min(1.,live);
       float drain=clamp((age-bf.z)/(${glsl(SURF_DRAIN)}*max(bf.z,1e-4)),0.,1.);
       float run=bf.x*lacy-far+wet;
       ahead=max(ahead,c*smoothstep(0.,.065,run)*(1.-smoothstep(.06,.3,run))*runFoam(age,bf.z));
       // The map replaces these bubbles where it carries the foam.
       if(carry<1.){
         // The uprush gives way to the backwash around the turn, not in one frame.
         float up=1.-smoothstep(.75*bf.z,1.2*bf.z,age);
         // A bore running over the previous backwash churns a wider, brighter foam line.
         float edge=bf.x*lacy-dry+wet;
         float over=up*smoothstep(0.,.06,older)*smoothstep(-.02,.02,edge);
         float width=mix(.05+.04*fleck.g,.13+.1*fleck.g+.05*surf,up)*(1.+.8*over);
         float band=(1.-smoothstep(.01,width,abs(edge-.3*width)))*c;
         float rim=band*boreFoam(age,bf.z)*(1.+.5*over);
         if(rim>.01){
           // Each bore carries its own bubbles, so a newer bore never moves an older one's.
           vec2 bubbles=textureGrad(tLace,bubblesAt+bank.yz*bf.x/.94,dpx/.94,dpy/.94).rg;
           lace=max(lace,smoothstep(.58-.13*surf,.96-.08*surf,bubbles.r*.72+bubbles.g*.24+min(rim,1.)*(.17+.22*fleck.g))*min(1.,rim*1.6));
         }
       }
       cover=max(cover,c);
       inside=max(inside,ins);
       thickness=max(thickness,smoothstep(0.,.48,ins)*(1.-.7*drain)*c);
       float mark=bf.y*lacy;
       damp=max(damp,(1.-smoothstep(mark-.09,mark,dry))*(1.-smoothstep(bf.z,bf.z*(1.+${glsl(SURF_DRAIN)})+1.2,age)));
       older=max(older,ins*(1.-drain));
     }
     float taper=1.-smoothstep(.78,1.,height/max(.0001,limit));
     vec3 V=normalize(eye);
     float gloss=pow(1.-clamp(V.y,0.,1.),4.);
     // Exposed beaches retain a stronger wet mark between sets. Taper
     // both film and mark before the distance cutoff on flat terrain.
     float margin=1.-smoothstep(1.34,1.55,dry);
     cover*=margin*taper;
     damp*=margin*taper;
     vec3 sand=outgoingLight*(1.-max(damp,cover)*(.28+.26*surf-.08*gloss));
     // Refract the grain through a shallow wedge, reflecting the lake sky.
     vec2 slope=.19*rip+bank.yz*.12*(1.-thickness);
     vec3 N=normalize(vec3(slope.x,1.,slope.y));
     vec3 R=reflect(-V,N);
     vec3 sky=mix(uSkyHorizon,uSkyZenith,pow(clamp(R.y,0.,1.),.55));
     #ifdef USE_MAP
       vec2 offset=(.008+.018*thickness)*(slope*3.-V.xz);
       sand*=mix(vec3(1.),texture2D(map,vMapUv+offset).rgb/max(texture2D(map,vMapUv).rgb,vec3(.3)),cover);
     #endif
     float fresnel=.012+.18*pow(1.-clamp(dot(V,N),0.,1.),4.);
     vec3 body=swashBody(uShallow)*(1.+.13*rip.y);
     vec3 sheet=mix(mix(sand,body,.24*thickness),sky,fresnel);
     vec3 result=mix(sand,sheet,cover);
     // The retreating film settles to a broader, dimmer reflection.
     vec2 uvSun=(p-uMapRect.xy)*uMapRect.zw;
     float visibility=uMapOn>.5 && all(lessThanEqual(abs(uvSun-.5),vec2(.5))) ? texture2D(tMap,uvSun).a : 1.;
     vec2 micro=texture2D(tRipple,p/.67+shoreCycle.x*vec2(-.13,.21)).rg*2.-1.;
     vec2 wetSlope=rip*.083+micro*.044;
     vec3 wetR=reflect(-V,normalize(vec3(wetSlope.x,1.,wetSlope.y)));
     float alignSun=clamp(dot(wetR,uSunDir),0.,1.);
     float glint=pow(alignSun,48.)*.096+pow(alignSun,340.)*1.1*cover;
     result+=uSunColor*glint*gloss*surf*max(cover,damp)*visibility*smoothstep(0.,.05,uSunDir.y)*min(1.,uGlitter);
     lace*=cover;
     if(carry>0.){
       vec2 torn=vec2(0.,1.);
       // Deeper than this the water surface itself shows the foam.
       if(shorePoint.y>-.02){
         // The map knows metres from the waterline. Look up the point this height and lobe of the
         // sheet corresponds to, so the foam ends where the sheet does.
         vec2 sea=bank.yz/max(.2,length(bank.yz));
         float known;
         vec4 m=carriedFoam(p-sea*(max(dry/lacy,shore)-shore),known);
         // Below the still waterline the sand is always under water, bore or not.
         float sheet=max(cover,1.-smoothstep(-.004,0.,shorePoint.y));
         float d=max(m.r*sheet,ahead);
         d=mix(ahead,d+m.g*(1.-d)*max(sheet,damp),known);
         if(d>.01){
           // The offset is in real metres. Read at the stretched point it would squeeze the lace.
           m.ba=carriedFoam(p,known).ba;
           torn=foamLace(tLace,p-m.ba,dpx,dpy,d);
           torn.x*=smoothstep(-.02,0.,shorePoint.y);
         }
       }
#ifdef CW_CONTROLS
       torn.x*=cwFilm.y;
#endif
       result=mix(result,foamLight(visibility)*torn.y,torn.x*carry);
       lace*=1.-carry;
     }
#ifdef CW_CONTROLS
     lace*=cwFilm.y;
#endif
     result=mix(result,shoreLight*.94,.79*lace*shoreStrength);
     outgoingLight=mix(outgoingLight,result,fade);
   }
 }
 #include <opaque_fragment>
 `,
      );
  }

  return { shoreUniforms, filmUniforms, bankFilm, contacts: createContacts(rect, shoreUniforms) };
}
