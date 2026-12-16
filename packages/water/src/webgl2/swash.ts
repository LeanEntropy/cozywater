import * as T from "three";
import type { MapRect } from "../core/waterMap.js";
import { createContacts } from "./contacts.js";
import { inject } from "./hooks.js";
export const shoreline = `
uniform sampler2D tShore,tLace;
uniform vec4 shoreRect,shoreCycle;
uniform vec3 shoreLight;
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
 uniform vec3 uShallow,uSkyHorizon,uSkyZenith;
 ` +
      inject(
        shader.fragmentShader,
        "#include <opaque_fragment>",
        `
#ifdef CW_CONTROLS
 vec3 relativePoint=shorePoint-vec3(0.,cwFilm.x,0.);
 #define shorePoint relativePoint
#endif
 if(shorePoint.y>-.06 && shorePoint.y<.46){
   vec2 p=shorePoint.xz;
   vec4 bank=bankSample((p-shoreRect.xy)*shoreRect.zw);
   // Anchor the wedge to the rendered mesh even between distance samples.
   float height=max(0.,shorePoint.y);
   float dry=mix(height*4.,max(0.,-bank.x),.52*smoothstep(0.,.09,height));
   vec3 eye=cameraPosition-shorePoint;
#ifdef CW_CONTROLS
   eye.y-=cwFilm.x;
   if(shoreCycle.w<=0.)dry=99.;
#endif
   float fade=(1.-smoothstep(.23,.46,shorePoint.y))*(1.-smoothstep(36.,84.,length(eye)));
   if(dry<1.55 && fade>0.){
     vec2 wave=arrival(p,bank.w);
     float ph=fract(wave.x);
     vec2 rip=texture2D(tRipple,p/4.5+shoreCycle.x*vec2(.16,-.23)).rg*2.-1.;
     vec2 fleck=texture2D(tLace,p/2.8).rg;
     float reach=shoreCycle.w*(.89+.24*fleck.g+.09*fleck.r);
     float edge=reach*wave.y*smoothstep(0.,.35,ph)*(1.-smoothstep(.35,1.,ph));
     float inside=edge-dry;
     float cover=smoothstep(-.018,.018,inside);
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
     float damp=(1.-smoothstep(peak-.07,peak+.085,dry))*(1.-smoothstep(.08,.96,age));
     vec3 V=normalize(eye);
     float gloss=pow(1.-clamp(V.y,0.,1.),4.);
     vec3 sand=outgoingLight*(1.-max(damp,cover)*(.44-.12*gloss));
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
     // The foot of the sheet is deep enough to hide most of the substrate.
     float foot=1.-smoothstep(0.,.105,height);
     vec3 sheet=mix(mix(sand,body,mix(.35+.31*thickness,.91,foot)),sky,fresnel);
     vec3 result=mix(sand,sheet,cover);
     vec2 bubbles=texture2D(tLace,p/.94+bank.yz*edge*.64+rip*.013).rg;
     float rim=1.-smoothstep(.012,.098+.08*fleck.g,abs(inside-.025));
     // Leave bubbles fixed in world space, progressively eroding their walls.
     vec2 cells=texture2D(tLace,p/.55).rg;
     float crust=1.-smoothstep(.018,.13,abs(peak-dry+.09*(cells.g-.5)));
     float residue=crust*smoothstep(.025,.12,age)*(1.-smoothstep(.16,.63,age));
     float lace=smoothstep(.87,1.08,bubbles.r*.6+bubbles.g*.24+rim*(.39+.32*fleck.g+.12*wave.y));
     float trace=smoothstep(.82,1.02,cells.r*.53+fleck.g*.24+residue*.57);
     #ifdef CW_CONTROLS
     lace*=cwFilm.y;
     trace*=cwFilm.y;
#endif
     result=mix(result,shoreLight*.94,.79*max(lace,.64*trace));
     outgoingLight=mix(outgoingLight,result,fade);
   }
 }
 #include <opaque_fragment>
 `,
      );
  }

  return { shoreUniforms, filmUniforms, bankFilm, contacts: createContacts(rect, shoreUniforms) };
}
