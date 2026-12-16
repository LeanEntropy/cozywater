import assert from "node:assert/strict";
import { test } from "vitest";
import { PerspectiveCamera, Vector3, WebGLCoordinateSystem, WebGPUCoordinateSystem } from "three";
import { PlanarMirror } from "../src/tsl/reflection.ts";

function eye() {
  const camera = new PerspectiveCamera(47, 1.7, 0.1, 200);
  camera.position.set(2, 6, 9);
  camera.lookAt(1, 2, 0);
  camera.updateMatrixWorld();
  return camera;
}

for (const [name, system, near] of [
  ["WebGL", WebGLCoordinateSystem, -1],
  ["WebGPU", WebGPUCoordinateSystem, 0],
]) {
  test(name + " oblique near plane clips only submerged geometry", () => {
    const camera = eye();
    const view = new PlanarMirror({ camera });
    for (const firstFrame of [true, false]) {
      if (!firstFrame) {
        camera.coordinateSystem = system;
        camera.updateProjectionMatrix();
      }
      assert.ok(view.prepare(camera, 2, system));
      const project = (y) => new Vector3(1, y, 0).project(view.camera).z;
      assert.ok(Math.abs(project(2) - near) < 1e-6);
      assert.ok(project(1.99) < near && project(2.01) > near);
      assert.equal(view.camera.position.y, -2);
      const center = new Vector3(1, 2, 0).applyMatrix4(view.textureMatrix);
      assert.ok(Math.abs(center.x - 0.5) < 1e-6 && Math.abs(center.y - 0.5) < 1e-6);
    }
    assert.equal(view.prepare(camera, 6, system), false);
    view.target.dispose();
  });
}

test("mirror respects layers and restores a nested target after an exception", () => {
  const initial = {};
  let target = initial,
    ended = 0;
  const mesh = { visible: true };
  const renderer = {
    getRenderTarget: () => target,
    getActiveCubeFace: () => 3,
    getActiveMipmapLevel: () => 1,
    autoClear: false,
    setRenderTarget(t, face, mip) {
      if (t === initial) assert.deepEqual([face, mip], [3, 1]);
      target = t;
    },
    render() {
      assert.equal(mesh.visible, false);
      throw Error("interrupt");
    },
  };
  const mirror = new PlanarMirror({
    renderer,
    camera: eye(),
    reflection: {
      layers: [3],
      detailLayer: 4,
      onEnd() {
        ended++;
      },
    },
  });
  for (const detail of [true, false]) {
    assert.throws(() => mirror.render(mesh, { mirror: 640, detail }), /interrupt/);
    assert.equal(mirror.camera.layers.mask, detail ? 24 : 8);
    assert.equal(mirror.target.width, 640);
    assert.equal(target, initial);
    assert.equal(mesh.visible, true);
    assert.equal(renderer.autoClear, false);
  }
  assert.equal(ended, 2);
  mirror.target.dispose();
});
