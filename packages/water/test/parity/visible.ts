import { type PresetInput, type Tier, tiers, Water } from "cozywater";
import { Water as GPUWater } from "cozywater/webgpu";
import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { WebGPURenderer } from "three/webgpu";
import { type BoatPose, eightAt, STEP, straightAt, uturnAt } from "./paths.js";
import { HULL } from "./seamMetric.js";
import { type Backend, nativeAdapter } from "./seams.js";

// The wake as a viewer meets it: public Water class, sun, fog, tone mapping and shipped sizes.

type Point = readonly [number, number, number];
export interface Shot {
  backend: Backend;
  tier: Tier;
  path: "uturn" | "eight" | "straight";
  /** m/s */
  speed: number;
  /** Frame to show. The raw check captures the same frame of the same path. */
  frame: number;
  strength: number;
  preset: PresetInput;
  /** Wake field width in metres: 32 in the gallery, 64 by default. */
  window: number;
  views: { eye: Point; target: Point }[];
}

const SECONDS = { uturn: 7, eight: 14, straight: 9 };
function posesOf({ path, speed }: Shot): BoatPose[] {
  const seconds = (SECONDS[path] * 5.6) / speed;
  if (path === "uturn") return uturnAt(speed, seconds).poses;
  if (path === "eight") return eightAt(speed, seconds).poses;
  return straightAt(speed, seconds, -25).poses;
}

/** The look of examples/stage.ts, plus a plain hull at the boat's pose. */
function stage() {
  const scene = new T.Scene();
  scene.background = new T.Color("#89bed5");
  scene.fog = new T.FogExp2("#ffe7c6", 0.009);
  const sun = new T.DirectionalLight("#ffdea7", 2.35);
  sun.position.set(10, 10, -18);
  const hull = new T.Mesh(
    new T.BoxGeometry(2 * HULL.halfWidth, 0.8, 2 * HULL.halfLength),
    new T.MeshStandardMaterial({ color: "#8a4b2a", roughness: 0.8 }),
  );
  hull.position.y = 0.15;
  scene.add(sun, new T.HemisphereLight("#d1e7ff", "#ffdaa3", 1.95), hull);
  return { scene, hull };
}

async function create(shot: Shot, scene: T.Scene, camera: T.PerspectiveCamera) {
  const options = {
    scene,
    camera,
    bounds: { size: 128 },
    preset: shot.preset,
    quality: shot.tier,
    wake: { window: shot.window },
  };
  function size(renderer: { setPixelRatio(r: number): void; setSize: T.WebGLRenderer["setSize"] }) {
    renderer.setPixelRatio(tiers[shot.tier].scale);
    renderer.setSize(innerWidth, innerHeight, false);
  }
  if (shot.backend === "webgpu") {
    const renderer = new WebGPURenderer({ powerPreference: "high-performance" });
    await renderer.init();
    size(renderer);
    return {
      renderer,
      water: new GPUWater({ ...options, renderer }),
      adapter: nativeAdapter(renderer),
      draw: () => renderer.render(scene, camera),
      settle: async () => {
        const { device } = renderer.backend as unknown as { device: GPUDevice };
        await device.queue.onSubmittedWorkDone();
      },
      release: () => renderer.dispose(),
    };
  }
  const renderer = new T.WebGLRenderer({ powerPreference: "high-performance" });
  size(renderer);
  const gl = renderer.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  // As in the examples: resolve opaque colour and depth first, then present.
  const buffer = new T.WebGLRenderTarget(gl.drawingBufferWidth, gl.drawingBufferHeight, {
    stencilBuffer: true,
    type: T.HalfFloatType,
  });
  const present = new FullScreenQuad(new T.MeshBasicMaterial({ map: buffer.texture }));
  return {
    renderer,
    water: new Water({ ...options, renderer }),
    adapter: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    draw() {
      renderer.setRenderTarget(buffer);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      present.render(renderer);
    },
    settle: async () => gl.finish(),
    release() {
      present.dispose();
      buffer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

let close = () => {};
/** Replay the run at 60 Hz and freeze it. Returns a function that shows one camera view. */
export async function open(shot: Shot) {
  close();
  const poses = posesOf(shot);
  const { scene, hull } = stage();
  const camera = new T.PerspectiveCamera(43, innerWidth / innerHeight, 0.08, 320);
  function look(index: number) {
    const view = shot.views[index];
    if (!view) throw Error(`Missing view ${index}`);
    camera.position.set(...view.eye);
    camera.lookAt(...view.target);
    camera.updateMatrixWorld();
  }
  look(0);
  const { renderer, water, adapter, draw, settle, release } = await create(shot, scene, camera);
  document.body.replaceChildren(renderer.domElement);
  await water.ready;
  let pose = poses[0];
  water.addWakeSource({
    id: "boat",
    // Explicit velocity: without it a paused update would stop the boat and its wake.
    pose: () =>
      pose && {
        x: pose.x,
        z: pose.z,
        yaw: pose.yaw,
        vx: pose.speed * pose.dirX,
        vz: pose.speed * pose.dirZ,
      },
    footprint: "box",
    radius: HULL.halfWidth,
    halfLength: HULL.halfLength,
    reserved: true,
    strength: shot.strength,
  });
  for (let i = 0; i <= shot.frame; i++) {
    pose = poses[i];
    if (!pose) throw Error(`Frame ${i} is past the end of the path`);
    water.update(i ? STEP : 0);
    if (i % 60 === 59) await settle();
  }
  if (!pose) throw Error("Empty path");
  hull.position.x = pose.x;
  hull.position.z = pose.z;
  hull.rotation.y = pose.yaw;
  let frame = 0;
  close = () => {
    cancelAnimationFrame(frame);
    water.dispose();
    hull.geometry.dispose();
    hull.material.dispose();
    release();
    close = () => {};
  };
  async function show(index: number) {
    cancelAnimationFrame(frame);
    look(index);
    // No time passes: this only moves the field and the mirror to the new camera.
    water.update(0);
    const repeat = () => {
      draw();
      frame = requestAnimationFrame(repeat);
    };
    repeat();
    await settle();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const { sources, trail, quality, time } = water.debugState();
    return { adapter, sources, trail, field: quality.wake, time, pose };
  }
  return show;
}

let show: Awaited<ReturnType<typeof open>> | undefined;
Object.assign(window, {
  openShot: async (shot: Shot) => {
    show = await open(shot);
  },
  showView: (index: number) => show?.(index),
  closeShot: () => close(),
});
