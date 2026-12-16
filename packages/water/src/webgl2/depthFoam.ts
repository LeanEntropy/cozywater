import * as T from "three";

// Resolve only the opaque depth already drawn into the HDR target. Keep
// the sampled texture separate from the active multisample attachment.
export function addDepthFoam(
  water: T.Mesh<T.BufferGeometry, T.ShaderMaterial>,
  enabled: () => boolean,
) {
  const mat = water.material;
  const clip = new T.Vector2();
  const depth = new T.DepthTexture(
    1,
    1,
    T.UnsignedInt248Type,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    T.DepthStencilFormat,
  );
  const copy = new T.WebGLRenderTarget(1, 1, { stencilBuffer: true, depthTexture: depth });
  mat.uniforms.tShoreDepth = { value: depth };
  mat.uniforms.shoreClip = { value: clip };
  water.onBeforeRender = (renderer, _scene, camera) => {
    const target = renderer.getRenderTarget();
    clip.set(0, 0);
    if (!enabled() || !target?.stencilBuffer || !(camera instanceof T.PerspectiveCamera)) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const { width: w, height: h } = target;
    copy.setSize(w, h);
    const source = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    renderer.setRenderTarget(copy);
    try {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      clip.set(camera.near, camera.far);
    } finally {
      renderer.setRenderTarget(target);
    }
  };
  return () => copy.dispose();
}
