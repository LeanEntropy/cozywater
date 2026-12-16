import { type Tier, tiers, Water, type WaterOptions } from "cozywater";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

type Point = [number, number, number];

export async function stage(
  preset: "pond" | "lake" | "river",
  title: string,
  caption: string,
  eye: Point,
  target: Point,
  shore?: WaterOptions["shore"],
) {
  const params = new URLSearchParams(location.search);
  const requested = params.get("tier");
  let tier: Tier =
    requested === "low" || requested === "high" || requested === "ultra" ? requested : "medium";
  const renderer = new T.WebGLRenderer();
  const gl = renderer.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
  if (params.has("hardware") && !/NVIDIA.*T1200/i.test(gpu)) throw Error(gpu);
  renderer.info.autoReset = false;
  document.body.append(renderer.domElement);
  document.body.classList.toggle("clean", params.has("clean"));
  for (const link of document.links)
    if (link.textContent?.toLowerCase() === preset) link.setAttribute("aria-current", "page");
  const heading = document.querySelector("h1");
  if (!heading) throw Error("Missing heading");
  heading.textContent = title;
  heading.after(caption);
  const [pause, reset] = document.querySelectorAll("button");
  const quality = document.querySelector("select");
  if (!quality) throw Error("Missing tier control");
  quality.selectedIndex = Object.keys(tiers).indexOf(tier);
  const scene = new T.Scene();
  scene.background = new T.Color("#89bed5");
  scene.fog = new T.FogExp2("#ffe7c6", 0.009);
  const sun = new T.DirectionalLight("#ffdea7", 2.35);
  sun.position.set(10, 10, -18);
  if (shore) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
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
  const water = new Water({
    renderer,
    scene,
    camera,
    bounds: { size: 128 },
    preset,
    quality: tier,
    shore,
    wake: { window: 32 },
  });
  await water.ready;
  // All tiers resolve opaque colour and depth before drawing water.
  const buffer = new T.WebGLRenderTarget(1, 1, { stencilBuffer: true, type: T.HalfFloatType });
  const present = new FullScreenQuad(new T.MeshBasicMaterial({ map: buffer.texture }));
  async function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(tiers[tier].scale);
    renderer.setSize(innerWidth, innerHeight, false);
    buffer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight);
    await water.setQuality(tier);
  }
  await resize();
  window.addEventListener("resize", resize);
  quality.onchange = async () => {
    tier = quality.value.toLowerCase() as Tier;
    quality.disabled = true;
    try {
      await resize();
    } finally {
      quality.disabled = false;
    }
  };
  let paused = false;
  pause.onclick = () => {
    paused = !paused;
    pause.textContent = paused ? "Resume" : "Pause";
  };
  function start(move: (time: number, dt: number) => void) {
    let last = performance.now(),
      time = 0;
    const probe: { before?: (now: number) => void; after?: () => void } = {};
    function frame(now: number) {
      const dt = paused ? 0 : Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      time += dt;
      probe.before?.(now);
      renderer.info.reset();
      if (!paused) move(time, dt);
      water.update(dt);
      renderer.setRenderTarget(buffer);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      present.render(renderer);
      probe.after?.();
      requestAnimationFrame(frame);
    }
    if (params.has("probe"))
      Object.assign(window, { demo: { water, renderer, scene, camera, gpu, buffer, probe } });
    frame(last);
    if (params.has("probe")) {
      const bench = window as Window & {
        finishCold?: (gl: WebGLRenderingContext, start: number) => void;
      };
      bench.finishCold?.(gl, last);
    }
  }
  return { scene, water, start };
}
