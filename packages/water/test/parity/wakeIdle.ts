import { DataTexture, DataUtils, RedFormat, WebGLRenderer } from "three";
import { WakeField } from "../../src/webgl2/wakeField.js";

/** Peak of all four channels of the wake map, and whether each render drew, while wakes come and go.
 * An idle map must hold zeros without being drawn. */
export async function wakeIdle() {
  const gl = new WebGLRenderer();
  const mask = new DataTexture(new Uint8Array([255]), 1, 1, RedFormat);
  mask.needsUpdate = true;
  const field = new WakeField(mask, 32, 128);
  const body = { x: 0, z: 0, dirX: 0, dirZ: 1, strength: 1, speed: 1, halfWidth: 1, halfLength: 1 };
  const results: { name: string; drawn: boolean; peak: number }[] = [];
  function render(name: string) {
    gl.info.reset();
    field.render(gl, 0.3 * results.length, 0, 4);
    const drawn = gl.info.render.calls > 0;
    const { width } = field.target;
    const data = new Uint16Array(width * width * 4);
    gl.readRenderTargetPixels(field.target, 0, 0, width, width, data);
    const peak = data.reduce((max, v) => Math.max(max, Math.abs(DataUtils.fromHalfFloat(v))), 0);
    results.push({ name, drawn, peak });
  }
  try {
    field.setSources([body]);
    render("active");
    field.setSources([]);
    render("ends");
    render("idle");
    field.setSources([body]);
    render("active");
    field.setSources([{ ...body, strength: 0 }]);
    render("ends");
    field.setSources([{ ...body, x: 500 }]);
    render("idle");
    for (const [name, left] of [
      ["active", 0.8],
      ["active", 0.1],
      ["ends", 0],
      ["idle", 0],
    ] as const) {
      field.splash.set(0, 0, left);
      render(name);
    }
    field.target.setSize(64, 64);
    render("ends");
    render("idle");
    // There and back again: the size is the same, but the content is gone.
    field.target.setSize(128, 128);
    field.target.setSize(64, 64);
    render("ends");
    render("idle");
    const loss = gl.getContext().getExtension("WEBGL_lose_context");
    if (!loss) throw Error("Cannot lose the context");
    const wait = (event: string) =>
      new Promise((done) => gl.domElement.addEventListener(event, done, { once: true }));
    const lost = wait("webglcontextlost");
    loss.loseContext();
    await lost;
    field.render(gl, 0, 0, 4);
    const restored = wait("webglcontextrestored");
    setTimeout(() => loss.restoreContext(), 50);
    await restored;
    render("ends");
    render("idle");
    field.setSources([body]);
    render("active");
    return results;
  } finally {
    for (const item of [field, mask, gl]) item.dispose();
  }
}
