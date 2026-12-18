import * as T from "three";
import type { MapRect } from "../core/waterMap.js";
import { createContacts } from "./contacts.js";
import { inject } from "./hooks.js";
export const shoreline = `
uniform sampler2D tShore,tLace;
uniform vec4 shoreRect,shoreCycle;
uniform vec3 shoreLight;
uniform float shoreStrength;
#ifdef CW_CONTROLS
uniform vec4 cwWave,cwFilm;
uniform vec3 cwSheet;
#endif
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
vec2 waveGroup(vec2 p){
 float patchNoise=sin(dot(p,vec2(.213,-.161))+.7*sin(dot(p,vec2(.155,.31))));
#ifdef CW_CONTROLS
 return vec2(cwWave.x*shoreCycle.x+dot(p,vec2(.29,.19))+patchNoise,patchNoise);
#else
 return vec2(.74*shoreCycle.x+dot(p,vec2(.29,.19))+patchNoise,patchNoise);
#endif
}
float runEnergy(vec2 group,float exposure){
 return (.82+.23*sin(group.x-1.1)+.11*group.y)*(1.+.19*exposure);
}
vec2 arrival(vec2 p,float exposure){
 vec2 group=waveGroup(p);
 float along=dot(p,vec2(.037,.053))+.12*group.y;
#ifdef CW_CONTROLS
 return vec2(shoreCycle.x+along*cwWave.y+.2*cwWave.z*sin(group.x),mix(1.,runEnergy(group,exposure),cwWave.z));
#else
 return vec2(shoreCycle.x+along+.2*sin(group.x),runEnergy(group,exposure));
#endif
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
 uniform vec3 uShallow,uSkyHorizon,uSkyZenith,uSunDir,uSunColor;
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
     vec2 wave=arrival(p,bank.w);
     float ph=fract(wave.x);
     vec2 rip=texture2D(tRipple,p/4.5+shoreCycle.x*vec2(.16,-.23)).rg*2.-1.;
     vec2 fleck=texture2D(tLace,p/2.8).rg;
     float reach=shoreCycle.w*(.89+.24*fleck.g+.09*fleck.r);
     float edge=reach*wave.y*smoothstep(0.,.35,ph)*(1.-smoothstep(.35,1.,ph));
     float inside=edge-dry+max(0.,-shorePoint.y)*6.;
     float cover=smoothstep(0.,.065,inside)*(1.-smoothstep(.78,1.,height/max(.0001,limit)));
     // Recover the previous crest energy so the tide mark stays on the sand.
     float age=fract(ph-.35);
     vec2 group=waveGroup(p);
     #ifdef CW_CONTROLS
     float delay=age+.2*cwWave.z*(sin(group.x-cwWave.x*age)-sin(group.x));
     float peak=reach*mix(1.,runEnergy(group-vec2(cwWave.x*delay,0.),bank.w),cwWave.z);
#else
     float delay=age+.2*(sin(group.x-.74*age)-sin(group.x));
     float peak=reach*runEnergy(group-vec2(.74*delay,0.),bank.w);
     #endif
     float damp=(1.-smoothstep(.78,1.,height/max(.0001,limit)))*(1.-smoothstep(peak-.09,peak,dry))*(1.-smoothstep(.08,.96,age));
     vec3 V=normalize(eye);
     float gloss=pow(1.-clamp(V.y,0.,1.),4.);
     // Exposed beaches retain a stronger wet mark between sets. Taper
     // both film and mark before the distance cutoff on flat terrain.
     float surf=smoothstep(.6,1.1,shoreCycle.w);
     float margin=1.-smoothstep(1.34,1.55,dry);
     cover*=margin;
     damp*=margin;
     vec3 sand=outgoingLight*(1.-max(damp,cover)*(.28+.26*surf-.08*gloss));
     // Refract the grain through a shallow wedge, reflecting the lake sky.
     float thickness=smoothstep(0.,.48,inside);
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
     vec2 bubbles=texture2D(tLace,p/.94+bank.yz*edge*.64+rip*.013).rg;
     float rim=1.-smoothstep(.012,.098+.08*fleck.g+.07*surf,abs(inside-.025-.022*surf));
     float lace=rim*cover*smoothstep(.58-.13*surf,.96-.08*surf,bubbles.r*.72+bubbles.g*.24+rim*(.17+.22*fleck.g+.1*wave.y));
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
