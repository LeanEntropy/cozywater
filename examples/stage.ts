import { type Tier, tiers, Water, type WaterOptions } from "cozywater";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { checkGpu } from "./hardware";

type Point = [number, number, number];

export async function stage(
  preset: "pond" | "lake" | "river",
  title: string,
  caption: string,
  eye: Point,
  target: Point,
  shore?: WaterOptions["shore"],
) {
  const host = await prepare(title, caption, eye, target, !!shore);
  const { renderer, scene, camera, tier } = host;
  const options: Omit<WaterOptions, "renderer" | "optics"> = {
    scene,
    camera,
    bounds: { size: 128 },
    preset,
    quality: tier,
    shore,
    wake: { window: 32 },
  };
  const water = !(renderer instanceof T.WebGLRenderer)
    ? new (await import("cozywater/webgpu")).Water({ ...options, renderer })
    : new Water({ ...options, renderer });
  await water.ready;
  return host.connect(water);
}

// Shared browser and camera setup. Hello Water supplies its own water instance.
export async function prepare(
  title: string,
  caption: string,
  eye: Point,
  target: Point,
  shadows = false,
) {
  const params = new URLSearchParams(location.search);
  const requested = params.get("tier");
  let tier: Tier =
    requested === "low" || requested === "high" || requested === "ultra" ? requested : "medium";
  const requestedGPU = params.get("renderer") === "webgpu";
  async function device() {
    try {
      const { WebGPURenderer } = await import("three/webgpu");
      const renderer = new WebGPURenderer({ powerPreference: "high-performance" });
      await renderer.init();
      if ("isWebGPUBackend" in renderer.backend && renderer.backend.isWebGPUBackend)
        return renderer;
      renderer.dispose();
    } catch (error) {
      console.warn("WebGPU unavailable", error);
    }
    const note = document.createElement("div");
    note.setAttribute("role", "status");
    note.textContent = "WebGPU unavailable. Using WebGL2.";
    document.querySelector("h1")?.after(note);
    return null;
  }
  const webgpu = requestedGPU ? await device() : null;
  const renderer = webgpu ?? new T.WebGLRenderer();
  const webgl = renderer instanceof T.WebGLRenderer ? renderer : null;
  const hardware = params.has("hardware") || params.has("gpu");
  // The hardware probe also checks the WebGL adapter on comparison runs.
  const gl =
    webgl?.getContext() ??
    (hardware ? document.createElement("canvas").getContext("webgl2") : null);
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  const gpu = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
  if (hardware) checkGpu(gpu, params.get("gpu"));
  renderer.info.autoReset = false;
  document.body.append(renderer.domElement);
  document.body.classList.toggle("clean", params.has("clean"));
  for (const link of document.links) {
    if (new URL(link.href).pathname === location.pathname)
      link.setAttribute("aria-current", "page");
  }
  const heading = document.querySelector("h1");
  if (!heading) throw Error("Missing heading");
  heading.textContent = title;
  heading.after(caption);
  const [pause, reset] = document.querySelectorAll("button");
  const quality = document.querySelector("select");
  if (!quality) throw Error("Missing tier control");
  const toggle = document.createElement("button");
  toggle.textContent = webgpu ? "Use WebGL2" : "Use WebGPU";
  toggle.onclick = () => {
    params.set("renderer", webgpu ? "webgl2" : "webgpu");
    params.set("tier", tier);
    location.search = params.toString();
  };
  const golden = params.get("hour") === "17.5";
  const light = document.createElement("button");
  light.textContent = golden ? "11:00" : "Golden hour";
  light.onclick = () => {
    params.set("tier", tier);
    params.set("hour", golden ? "11" : "17.5");
    location.search = params.toString();
  };
  const clock = document.querySelector(".clock");
  if (clock) clock.after(toggle);
  else quality.after(light, toggle);
  quality.selectedIndex = Object.keys(tiers).indexOf(tier);
  const scene = new T.Scene();
  scene.background = new T.Color("#89bed5");
  scene.fog = new T.FogExp2("#ffe7c6", 0.009);
  const sun = new T.DirectionalLight("#ffdea7", 2.35);
  sun.position.set(10, 10, -18);
  if (shadows) {
    renderer.shadowMap.enabled = true;
    if (webgl) {
      webgl.shadowMap.autoUpdate = false;
      webgl.shadowMap.needsUpdate = true;
    }
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, {
      left: -16,
      right: 16,
      top: 16,
      bottom: -16,
      near: 0.5,
      far: 55,
    });
    sun.shadow.normalBias = 0.03;
    sun.shadow.camera.updateProjectionMatrix();
  }
  scene.add(sun, new T.HemisphereLight("#d1e7ff", "#ffdaa3", 1.95));
  if (golden) {
    sun.color.set("#ffad60");
    sun.position.set(8, 4, -18);
    scene.background.set("#e99765");
    scene.fog.color.set("#ffbd87");
    scene.traverse((light) => {
      if (light instanceof T.HemisphereLight) light.intensity = 1.1;
    });
  }
  const camera = new T.PerspectiveCamera(43, innerWidth / innerHeight, 0.08, 320);
  camera.position.set(...eye);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...target);
  controls.maxPolarAngle = Math.PI * 0.45;
  controls.minDistance = 4;
  controls.maxDistance = 23;
  controls.enablePan = false;
  controls.update();
  controls.saveState();
  reset.onclick = () => controls.reset();

  const connect = async (water: Water | import("cozywater/webgpu").Water) => {
    if (params.has("rain")) water.look.rain = 1;
    // All tiers resolve opaque colour and depth before drawing water.
    const buffer = new T.WebGLRenderTarget(1, 1, { stencilBuffer: true, type: T.HalfFloatType });
    const present = new FullScreenQuad(new T.MeshBasicMaterial({ map: buffer.texture }));
    async function resize() {
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(tiers[tier].scale);
      renderer.setSize(innerWidth, innerHeight, false);
      if (webgl && gl) buffer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight);
      await water.setQuality(tier);
    }
    await resize();
    window.addEventListener("resize", resize);
    const onTier = new Set<(tier: Tier) => void>();
    quality.onchange = async () => {
      tier = quality.value.toLowerCase() as Tier;
      quality.disabled = true;
      try {
        await resize();
        for (const listener of onTier) listener(tier);
      } finally {
        quality.disabled = false;
      }
    };
    let paused = false;
    pause.onclick = () => {
      paused = !paused;
      pause.textContent = paused ? "Resume" : "Pause";
    };
    function start(move?: (time: number, dt: number) => void) {
      let last = performance.now(),
        time = 0;
      const probe: {
        before?: (now: number) => void;
        after?: () => void;
        step?: () => void;
        playing?: boolean;
      } = {};
      // The benchmark steps 1/60 s a frame, so two builds draw the same frames.
      const replay = params.has("replay");
      function frame(now: number) {
        const real = Math.max(0, Math.min(0.05, (now - last) / 1000));
        const dt = paused || (replay && !probe.playing) ? 0 : replay ? 1 / 60 : real;
        last = now;
        time += dt;
        probe.before?.(now);
        renderer.info.reset();
        if (!paused) move?.(time, dt);
        water.update(dt);
        if (webgpu) webgpu.render(scene, camera);
        else if (webgl) {
          webgl.setRenderTarget(buffer);
          webgl.render(scene, camera);
          webgl.setRenderTarget(null);
          present.render(webgl);
        }
        probe.after?.();
        requestAnimationFrame(frame);
      }
      if (params.has("probe"))
        Object.assign(window, { demo: { water, renderer, scene, camera, gpu, buffer, probe } });
      if (params.has("fixed") && params.has("probe")) {
        // Deterministic integration for both floating poses and wake history.
        let ticks = 0;
        probe.step = () => {
          time = ++ticks * 0.05;
          move?.(time, 0.05);
          water.update(0.05);
        };
        for (let i = 0; i < 40; i++) probe.step();
        paused = true;
      }
      frame(last);
      if (params.has("probe")) {
        const bench = window as Window & {
          finishGPU?: (device: GPUDevice, start: number) => void;
          finishCold?: (gl: WebGLRenderingContext, start: number) => void;
        };
        if (webgpu && "device" in webgpu.backend)
          bench.finishGPU?.(webgpu.backend.device as GPUDevice, last);
        if (gl && webgl) bench.finishCold?.(gl, last);
      }
    }
    return {
      params,
      scene,
      water,
      start,
      camera,
      controls,
      tier,
      onTier,
      sun,
      golden,
      renderer,
      canvas: renderer.domElement,
    };
  };
  return { renderer, scene, camera, tier, sun, golden, connect };
}
