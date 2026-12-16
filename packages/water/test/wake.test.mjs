import assert from "node:assert/strict";
import { DataTexture, RenderTarget } from "three";
import { test } from "vitest";
import { WakeField } from "../src/tsl/wakeField.ts";

test("wake draw restores the host face and mip even on failure", () => {
  const fallback = new DataTexture();
  const field = new WakeField(fallback, 128, 32);
  const previous = new RenderTarget();
  const calls = [];
  const renderer = {
    getRenderTarget: () => previous,
    getActiveCubeFace: () => 2,
    getActiveMipmapLevel: () => 1,
    setRenderTarget: (...args) => calls.push(args),
    render: () => {
      throw Error("interrupted");
    },
  };
  assert.throws(() => field.render(renderer, 1.15, -2.12, 1), /interrupted/);
  assert.deepEqual(calls, [[field.target], [previous, 2, 1]]);
  assert.deepEqual(field.rect.toArray(), [1.25, -2, 32, 1]);
  previous.dispose();
  field.dispose();
  fallback.dispose();
});

test("wake field releases its render resources and leaves the host footprint alive", () => {
  const mask = new DataTexture();
  const field = new WakeField(mask, 256);
  const released = [];
  for (const [name, resource] of [
    ["target", field.target],
    ["material", field.material],
    ["mask", mask],
  ]) {
    resource.addEventListener("dispose", () => released.push(name));
  }
  field.dispose();
  assert.deepEqual(released, ["target", "material"]);
  mask.dispose();
});
