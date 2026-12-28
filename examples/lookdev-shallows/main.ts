import { tiers, Water } from "cozywater";
import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { build, floor, posts } from "./scene";

const params = new URLSearchParams(location.search);
const cinema = params.has("cinema");
const tier = params.has("medium") && !cinema ? "medium" : "ultra";
const renderer = new T.WebGLRenderer({ powerPreference: "high-performance" });
document.body.append(renderer.domElement);
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.info.autoReset = false;
const scene = new T.Scene();
scene.background = new T.Color("#5d9ed4");
scene.fog = new T.FogExp2("#bfdeed", 0.011);
const camera = new T.PerspectiveCamera(36, 1.5, 0.08, 120);
camera.position.set(0, 7, 9);
camera.lookAt(0, 0, 0);
const light = new T.DirectionalLight("#fff0c9", 3.2);
light.position.set(6, 8, -6);
light.castShadow = true;
light.shadow.mapSize.setScalar(tier === "ultra" ? 4096 : 2048);
Object.assign(light.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 30 });
light.shadow.camera.updateProjectionMatrix();
light.shadow.normalBias = 0.012;
scene.add(light, new T.HemisphereLight("#bbddff", "#ffe5ae", 1.85));
scene.traverse((obj) => {
  if (obj instanceof T.Light) obj.layers.enable(3);
});
build(scene, tier === "ultra");
const water = new Water({
  scene,
  camera,
  renderer,
  bounds: { size: 64 },
  quality: tier,
  preset: "pond",
  optics: params.has("off")
    ? {}
    : {
        bentRay: true,
        ...(params.has("ray") ? {} : { caustics: params.has("jacobian") ? "jacobian" : "tile" }),
        fineGlitter: !params.has("ray") && !params.has("focus"),
        spectral: !params.has("ray") && !params.has("focus") && !params.has("fine"),
      },
  shore: {
    source: { heightmap: (x, z) => floor(x, z) - 0.35 },
    ramp: { sheet: "#6adab5", shallow: "#099bac", deep: "#002753", shelf: 1.3 },
  },
  reflection: { layers: [3] },
});
await water.ready;
water.setPreset({
  calm: 0.779,
  reflection: 3.2,
  glitter: 0.012,
  deep: params.has("off") ? "#003557" : "#00457c",
  shallow: "#00c3b6",
  absorb: 0.32,
  shoreFoam: 0,
  wakeFoam: 0,
});
water.enableInteractive({
  size: tier === "ultra" ? 30 : 14,
  resolution: tier === "ultra" ? 512 : 192,
  follow: () => ({ x: 1.93, z: -1.35 }),
});
// In probe mode compare one incident wave with the same geometry and no solver boundary.
const rebound = params.has("probe") && params.has("rebound");
if (!rebound || params.get("rebound") !== "control") {
  for (const [x, z] of posts) water.addObstacle({ x, z, radius: 0.24, reflect: 0.5 });
}
if (rebound) water.splash({ x: posts[1][0] - 1, z: posts[1][1] }, 0.45, 0.22);
const buffer = new T.WebGLRenderTarget(1, 1, { stencilBuffer: true, type: T.HalfFloatType });
// Gather bright neighbours in linear light before the display transform.
const present = new FullScreenQuad(
  new T.ShaderMaterial({
    uniforms: { source: { value: buffer.texture } },
    vertexShader: `varying vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `uniform sampler2D source;
    varying vec2 coord;
    void main(){
      vec3 c=texture2D(source,coord).rgb;
      vec3 halo=vec3(0.);
      for(int i=0;i<12;i++){
        float a=float(i)*2.4;
        vec2 d=vec2(cos(a)*.667,sin(a))*(.001+.00068*float(i));
        halo+=max(texture2D(source,coord+d).rgb-.72,0.);
      }
      c+=halo*.014;
      c*=mix(vec3(.89,1.06,1.04),vec3(1.12,1.05,.93),smoothstep(.1,.7,c.r));
      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }),
);
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
// Retain the study's 3:2 framing at 3840 pixels wide. Accumulate in linear HDR.
const taps = [
  [-3, -1],
  [1, -3],
  [3, 1],
  [-1, 3],
];
const sum = cinema
  ? new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  : null;
const accumulate = new FullScreenQuad(
  new T.MeshBasicMaterial({
    map: buffer.texture,
    transparent: true,
    opacity: 1 / taps.length,
    blending: T.AdditiveBlending,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
  }),
);
function resize() {
  const h = cinema ? 2560 : Math.round(Math.min(innerHeight, innerWidth / 1.5) * tiers[tier].scale);
  renderer.setSize(Math.round(h * 1.5), h, false);
  buffer.setSize(renderer.domElement.width, h);
  sum?.setSize(renderer.domElement.width, h);
}
resize();
window.addEventListener("resize", resize);
// No timed impulses: every ring on this water needs a visible cause. The surface moves with
// the wind; `?probe&rebound` drops the single test splash above.
function draw(dt: number) {
  renderer.info.reset();
  water.update(dt);
  if (sum) {
    renderer.setRenderTarget(sum);
    renderer.clear();
    for (const [x, y] of taps) {
      camera.setViewOffset(sum.width, sum.height, x / 8, y / 8, sum.width, sum.height);
      renderer.setRenderTarget(buffer);
      renderer.render(scene, camera);
      renderer.setRenderTarget(sum);
      renderer.autoClear = false;
      accumulate.render(renderer);
      renderer.autoClear = true;
    }
    camera.clearViewOffset();
    (present.material as T.ShaderMaterial).uniforms.source.value = sum.texture;
  } else {
    renderer.setRenderTarget(buffer);
    renderer.render(scene, camera);
  }
  renderer.setRenderTarget(null);
  present.render(renderer);
}
if (params.has("probe"))
  Object.assign(window, { shallows: { renderer, draw, material: water.mesh.material } });
else {
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    draw(Math.max(0, Math.min(0.05, (now - last) / 1000)));
    last = now;
  });
}
