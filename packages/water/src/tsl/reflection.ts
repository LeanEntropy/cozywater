import {
  HalfFloatType,
  type Light,
  type LightShadow,
  LinearMipmapLinearFilter,
  type Mesh,
  RenderTarget,
  WebGPUCoordinateSystem,
} from "three/webgpu";
import { MirrorCamera } from "../core/mirrorCamera.js";
import type { QualitySettings } from "../core/presets.js";
import type { WaterOptions } from "../webgpu.js";

export class PlanarMirror extends MirrorCamera {
  readonly target = new RenderTarget(16, 16, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
  });
  constructor(private readonly host: WaterOptions) {
    super();
    const opts = host.reflection || {};
    this.target.texture.name = "water-reflection";
    this.camera.layers.disableAll();
    for (const layer of opts.layers ?? [0]) this.camera.layers.enable(layer);
  }
  render(mesh: Mesh, q: QualitySettings, level: number) {
    const { renderer, camera, scene, reflection: opts = {} } = this.host;
    if (!opts || !this.prepare(camera, level, WebGPUCoordinateSystem)) return false;
    const width = opts.scale === undefined ? q.mirror : renderer.domElement.width * opts.scale;
    this.target.setSize(
      Math.max(16, Math.round(width)),
      Math.max(16, Math.round(width / camera.aspect)),
    );
    if (opts.detailLayer !== undefined)
      this.camera.layers[q.detail ? "enable" : "disable"](opts.detailLayer);
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    const visible = mesh.visible;
    const clear = renderer.autoClear;
    mesh.visible = false;
    // three redraws every automatic shadow map once per camera. The mirror reads
    // the maps the main view draws, as the WebGL2 mirror does.
    const paused: LightShadow[] = [];
    scene.traverse((o) => {
      const { isLight, castShadow, shadow } = o as Light & { shadow?: LightShadow };
      if (!isLight || !castShadow || !shadow?.autoUpdate) return;
      shadow.autoUpdate = false;
      paused.push(shadow);
    });
    try {
      opts.onBegin?.();
      try {
        renderer.autoClear = true;
        renderer.setRenderTarget(this.target);
        renderer.render(scene, this.camera);
      } finally {
        renderer.setRenderTarget(previous, face, mip);
        renderer.autoClear = clear;
        opts.onEnd?.();
      }
    } finally {
      mesh.visible = visible;
      for (const shadow of paused) shadow.autoUpdate = true;
    }
    return true;
  }
}
