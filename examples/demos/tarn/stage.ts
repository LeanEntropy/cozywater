import { tiers } from "cozywater";
import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { FilmClock } from "./clock";

const names = ["low", "medium", "high", "ultra"] as const;
type Quality = (typeof names)[number];
export async function stage(params: URLSearchParams) {
  const asked = params.get("quality") as Quality | null;
  const quality: Quality = asked && names.includes(asked) ? asked : "ultra";
  const status = document.querySelector("output");
  if (!status) throw Error("Missing status element");
  // `?clean` hides the title panel and quality badge, e.g. for the film capture.
  if (params.has("clean"))
    document.head.append(
      Object.assign(document.createElement("style"), { textContent: "aside,output{display:none}" }),
    );
  async function device() {
    if (params.get("renderer") === "webgl2") return;
    try {
      const { WebGPURenderer } = await import("three/webgpu");
      const gpu = new WebGPURenderer({ powerPreference: "high-performance", antialias: true });
      await gpu.init();
      if ("isWebGPUBackend" in gpu.backend && gpu.backend.isWebGPUBackend) return gpu;
      gpu.dispose();
    } catch (e) {
      console.warn("WebGPU unavailable", e);
    }
  }
  const gpu = await device();
  const renderer =
    gpu ?? new T.WebGLRenderer({ powerPreference: "high-performance", antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.info.autoReset = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.94;
  document.body.append(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, 0.08, 320);
  renderer.setPixelRatio(tiers[quality].scale);
  // The WebGL2 submerged pass needs a readable linear colour and depth target.
  const buffer = gpu
    ? null
    : new T.WebGLRenderTarget(1, 1, { stencilBuffer: true, type: T.HalfFloatType });
  const present = buffer
    ? new FullScreenQuad(new T.MeshBasicMaterial({ map: buffer.texture }))
    : null;
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    buffer?.setSize(renderer.domElement.width, renderer.domElement.height);
  };
  resize();
  window.addEventListener("resize", resize);
  const backend = gpu ? "WebGPU" : "WebGL2";
  status.textContent = `${quality[0].toUpperCase()}${quality.slice(1)}  /  ${backend}${!gpu && !params.has("renderer") ? " (WebGPU unavailable)" : ""}`;
  const probe: { before?: (now: number) => void; after?: () => void; playing?: boolean } = {};
  // The benchmark steps one tick a frame, so two builds draw the same frames.
  const replay = params.has("replay");
  function play(tick: (dt: number, frame: number) => void) {
    const clock = new FilmClock(tick);
    const draw = () => {
      if (renderer instanceof T.WebGLRenderer && buffer && present) {
        renderer.setRenderTarget(buffer);
        renderer.render(scene, camera);
        renderer.setRenderTarget(null);
        present.render(renderer);
      } else renderer.render(scene, camera);
    };
    const step = () => {
      renderer.info.reset();
      clock.step();
      draw();
    };
    if (params.has("probe"))
      Object.assign(window, { demo: { clock, renderer, probe, step, draw, camera, scene } });
    if (params.has("fixed")) {
      step();
      window.addEventListener("keydown", (e) => {
        if (e.code === "Space") {
          e.preventDefault();
          if (!e.repeat) step();
        }
      });
    } else
      renderer.setAnimationLoop((now) => {
        probe.before?.(now);
        renderer.info.reset();
        if (!replay) clock.advance(now);
        else if (probe.playing || !clock.frame) clock.step();
        draw();
        probe.after?.();
      });
  }
  return { scene, renderer, camera, play, gpu, quality };
}
