import { swellHeight, windShelter, windWaveHeight } from "cozywater";
import { bakeWaterMap, shoreAt, shoreDistance, shoreWave, WaterMapCPU } from "cozywater/bake";
import * as T from "three";
import { swellUniforms } from "../../src/core/params";
import { MAP_DEPTH_RANGE } from "../../src/core/waterMap";
import { MAP_SAMPLE_GLSL, SWELL_GLSL, WIND_WAVES_GLSL } from "../../src/shaders/surface.glsl";
import { shoreline } from "../../src/webgl2/swash";

function parity() {
  const renderer = new T.WebGLRenderer();
  const gl = renderer.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
  const required = new URLSearchParams(location.search).get("gpu");
  if (required && !new RegExp(required, "i").test(gpu)) throw Error(`Unexpected GPU ${gpu}`);
  if (!gl.getExtension("EXT_color_buffer_float"))
    throw Error("Floating point color targets required");

  const n = 32;
  const rect = { x0: 0, z0: 0, sizeX: n, sizeZ: n };
  const map = bakeWaterMap(rect, n, (x, z) => ({
    depth: Math.min(8, (x * z) / 88),
    flowX: 0,
    flowZ: 0,
    sun: 1,
  }));
  const cpu = WaterMapCPU.fromTexture(map, rect, 8);
  const bytes = shoreDistance(
    Uint8Array.from({ length: n * n }, (_, i) =>
      Number(i % n > 6 + 4 * Math.sin(Math.floor(i / n) * 0.35)),
    ),
    n,
  );
  const shore = new T.DataTexture(bytes, n, n, T.RedFormat);
  shore.minFilter = shore.magFilter = T.LinearFilter;
  shore.needsUpdate = true;
  const target = new T.WebGLRenderTarget(n, n, { type: T.FloatType, depthBuffer: false });
  const waves = swellUniforms();
  const uniforms = {
    uMapRect: { value: new T.Vector4(0, 0, 1 / n, 1 / n) },
    uMapOn: { value: 1 },
    tMap: { value: map },
    tShore: { value: shore },
    shoreCycle: { value: new T.Vector4() },
    uTime: { value: 0 },
    uWaveA: { value: waves.a },
    uWaveB: { value: waves.b },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `
  uniform float uTime;
  ${MAP_SAMPLE_GLSL}
  ${SWELL_GLSL}
  ${shoreline}
  void main(){
   vec2 p=gl_FragCoord.xy, q=p;
   vec3 normal=vec3(0.,1.,0.);
   for(int i=0;i<4;i++) q=p-swellDisp(q,.7,0.,normal).xz;
   gl_FragColor=vec4(mapSample(p).r*${MAP_DEPTH_RANGE}.0,
     swellDisp(q,.7,0.,normal).y,bankSample(p*uMapRect.zw).r,arrival(p,0.).x);
  }`,
  });
  const geometry = new T.PlaneGeometry(2, 2);
  const plane = new T.Mesh(geometry, material);
  plane.frustumCulled = false;
  const buffer = new Float32Array(n * n * 4);
  const errors = [0, 0, 0, 0];
  const times = [0, 1.4, 7.7, 15.2];
  for (const t of times) {
    uniforms.uTime.value = t;
    uniforms.shoreCycle.value.x = t / 3.2;
    renderer.setRenderTarget(target);
    renderer.render(plane, new T.Camera());
    renderer.readRenderTargetPixels(target, 0, 0, n, n, buffer);
    for (let i = 0; i < n * n; i++) {
      const x = (i % n) + 0.5,
        z = Math.floor(i / n) + 0.5;
      const ref = [
        cpu.sample(x, z).depth,
        swellHeight(x, z, t, 0.7),
        shoreAt(bytes, n, x, z),
        shoreWave(x, z, t / 3.2).phase,
      ];
      ref.forEach((v, c) => {
        const diff = (buffer[4 * i + c] ?? NaN) - v;
        const e = Math.abs(c === 3 ? diff - Math.round(diff) : diff);
        errors[c] = Math.max(errors[c] ?? 0, e);
      });
    }
  }
  // Wind waves: the shader chunk of both stages against the CPU twin, with the depth shelter
  // read from the same map. Spacing 0 keeps every wave at full height, as a query does.
  const windDeg = 30,
    windAmp = 0.05,
    shelter = 0.6;
  const windMaterial = new T.ShaderMaterial({
    uniforms: {
      ...uniforms,
      uWindWaves: {
        value: new T.Vector4(
          Math.cos((windDeg * Math.PI) / 180),
          Math.sin((windDeg * Math.PI) / 180),
          windAmp,
          shelter,
        ),
      },
    },
    vertexShader: material.vertexShader,
    fragmentShader: `
  uniform float uTime;
  ${MAP_SAMPLE_GLSL}
  ${WIND_WAVES_GLSL}
  void main(){
   vec2 p=gl_FragCoord.xy*3.-17., slope;
   float depth=mapSample(gl_FragCoord.xy).r*${MAP_DEPTH_RANGE}.0;
   float h=windWaves(p,uWindWaves.z*windShelter(depth),0.,slope);
   gl_FragColor=vec4(h,slope,0.);
  }`,
  });
  plane.material = windMaterial;
  let wind = 0,
    windSlope = 0;
  for (const t of times) {
    uniforms.uTime.value = t;
    renderer.setRenderTarget(target);
    renderer.render(plane, new T.Camera());
    renderer.readRenderTargetPixels(target, 0, 0, n, n, buffer);
    for (let i = 0; i < n * n; i++) {
      const u = (i % n) + 0.5,
        v = Math.floor(i / n) + 0.5;
      const x = u * 3 - 17,
        z = v * 3 - 17;
      const amp = windAmp * windShelter(cpu.sample(u, v).depth, shelter);
      const h = (a: number, b: number) => windWaveHeight(a, b, t, amp, windDeg);
      const d = 1e-3;
      wind = Math.max(wind, Math.abs((buffer[4 * i] ?? NaN) - h(x, z)));
      windSlope = Math.max(
        windSlope,
        Math.abs((buffer[4 * i + 1] ?? NaN) - (h(x + d, z) - h(x - d, z)) / (2 * d)),
        Math.abs((buffer[4 * i + 2] ?? NaN) - (h(x, z + d) - h(x, z - d)) / (2 * d)),
      );
    }
  }
  windMaterial.dispose();
  for (const resource of [geometry, material, map, shore, target, renderer]) resource.dispose();
  return { gpu, count: n * n * times.length, errors, wind, windSlope };
}
Object.assign(window, { parity });

Object.assign(window, {
  shore: async () => (await import("./shore.js")).shore(),
  wakes: async () => (await import("./wakes.js")).wakes(),
  transmission: async () => (await import("./transmission.js")).transmission(),
});
