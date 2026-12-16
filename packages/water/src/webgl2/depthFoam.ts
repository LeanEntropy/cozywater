import * as T from "three";

// Snapshot linear colour and depth together before the surface draw. A separate
// destination also permits resolving MSAA without sampling an active attachment.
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
  const copy = new T.WebGLRenderTarget(1, 1, {
    stencilBuffer: true,
    depthTexture: depth,
    type: T.HalfFloatType,
  });
  mat.uniforms.tSubmerged = { value: copy.texture };
  const foam = { value: false };
  mat.uniforms.useDepthFoam = foam;
  mat.uniforms.tShoreDepth = { value: depth };
  mat.uniforms.shoreClip = { value: clip };
  water.onBeforeRender = (renderer, _scene, camera) => {
    const target = renderer.getRenderTarget();
    clip.set(0, 0);
    if (
      !target?.stencilBuffer ||
      !target.depthBuffer ||
      target.textures.length !== 1 ||
      !(camera instanceof T.PerspectiveCamera)
    )
      return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const { width: w, height: h } = target;
    // A multisample resolve requires identical source and destination formats.
    if (copy.texture.type !== target.texture.type) {
      copy.dispose();
      copy.texture.type = target.texture.type;
    }
    copy.setSize(w, h);
    foam.value = enabled();
    const source = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    renderer.setRenderTarget(copy);
    try {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
      gl.blitFramebuffer(
        0,
        0,
        w,
        h,
        0,
        0,
        w,
        h,
        gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT,
        gl.NEAREST,
      );
      clip.set(camera.near, camera.far);
    } finally {
      renderer.setRenderTarget(target);
    }
  };
  return () => copy.dispose();
}
