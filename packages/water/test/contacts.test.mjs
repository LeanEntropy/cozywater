import assert from "node:assert/strict";
import { test } from "vitest";
import { createContacts } from "../src/webgl2/contacts.ts";

test("surf wraps obstacle foam, then clears the sheltered side when wind drops", () => {
  const image = { width: 64, data: new Uint8Array(64 * 64 * 4) };
  const field = createContacts(
    { x0: -32, z0: -32, sizeX: 64, sizeZ: 64 },
    { tShore: { value: { image } } },
  );
  const rock = field.addObstacle({ x: 0, z: 0, radius: 1 });
  const data = field.contactUniforms.tContact.value.image.data;
  // Uniform depth gives the fallback offshore direction (0.6, 0.8).
  function probe(rings, strength) {
    field.setFoam(rings, 0, strength);
    field.updateContacts(0, 0, 0, () => {});
    return [data[262 * 512 + 260], data[249 * 512 + 251], data[240 * 512 + 244]];
  }
  assert.deepEqual(probe(1, 1), [255, 0, 0]);
  assert.deepEqual(probe(2, 1), [255, 255, 0]);
  assert.deepEqual(probe(2, 0), [255, 0, 0]);
  rock.remove();
  assert.deepEqual(probe(2, 1), [0, 0, 0]);
  field.dispose();
});
