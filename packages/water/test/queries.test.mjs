import assert from "node:assert/strict";
import { Floater, SWELL, swellHeight, WaterQueries } from "cozywater";
import { Vector2 } from "three";
import { test } from "vitest";

const same = (actual, expected, what) =>
  assert(Object.is(actual, expected), `${what}: ${actual} against ${expected}`);

// The formula as it stood in 0.4.3, with every constant worked out where it is used.
function reference(x, z, t, scale, waves, orbit) {
  const rad = (w) => w.dirDeg * (Math.PI / 180);
  const steep = (k, amp) => (amp > 1e-6 ? 0.6 / (k * amp * 4) : 0);
  const phase = (w, px, pz) => {
    const k = (2 * Math.PI) / w.length;
    const along = Math.cos(rad(w)) * px + Math.sin(rad(w)) * pz;
    return [k, k * along - Math.sqrt(9.81 * k) * t + w.phase];
  };
  let [px, pz] = [x, z];
  for (let i = 0; i < 4; i++) {
    let [dx, dz] = [0, 0];
    for (const w of waves) {
      const [k, th] = phase(w, px, pz);
      const size = w.amp * scale;
      dx += steep(k, w.amp) * size * Math.cos(rad(w)) * Math.cos(th);
      dz += steep(k, w.amp) * size * Math.sin(rad(w)) * Math.cos(th);
    }
    [px, pz] = [x - dx, z - dz];
  }
  let y = 0;
  for (const w of waves) {
    const [k, th] = phase(w, px, pz);
    const speed = steep(k, w.amp) * w.amp * scale * Math.sqrt(9.81 * k) * Math.sin(th);
    orbit.x += speed * Math.cos(rad(w));
    orbit.y += speed * Math.sin(rad(w));
    y += w.amp * scale * Math.sin(th);
  }
  return y;
}

test("swell keeps its exact height and speed for any list of waves", () => {
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const wave = () => ({
    dirDeg: random() * 360,
    length: 1 + random() * 40,
    amp: random() < 0.1 ? 0 : random() * 0.3,
    phase: random() * 6,
  });
  const edited = [wave(), wave()];
  for (let i = 0; i < 3000; i++) {
    // The game may change a list between two calls.
    edited[i % 2].amp = random() * 0.3;
    edited[i % 2].dirDeg = random() * 360;
    const count = [0, 1, 4, 9][i % 4];
    const lists = [SWELL, edited, Array.from({ length: count }, wave)];
    const at = [random() * 200 - 100, random() * 200 - 100, random() * 900, random() * 1.5];
    for (const waves of lists) {
      const orbit = new Vector2(1, 2),
        expected = new Vector2(1, 2);
      same(swellHeight(...at, waves, orbit), reference(...at, waves, expected), "height");
      same(orbit.x, expected.x, "speed x");
      same(orbit.y, expected.y, "speed z");
    }
  }
});

function pond(depthAt, extra = {}) {
  const queries = new WaterQueries();
  const reads = { depth: 0, flow: 0 };
  queries.addBody({
    id: "pond",
    priority: 1,
    level: 0.5,
    depthAt: (x, z) => {
      reads.depth++;
      return depthAt(x, z);
    },
    flowAt: () => {
      reads.flow++;
      return [0.3, -0.2];
    },
    flowSpeed: () => 2,
    swellAmp: () => 0.7,
    ...extra,
  });
  queries.time = 12.5;
  return { queries, reads };
}

test("height queries read the depth once, skip the flow and match sample()", () => {
  const other = pond(() => 8).queries;
  const { queries } = pond((x) => x, { surfAt: (_x, z, depth) => 0.01 * depth * z });
  queries.addBody({
    id: "spring",
    priority: 2,
    level: 3,
    // A body may ask other water while it answers.
    depthAt: (x) => (other.heightAt(x, 0) && x > 6 ? 0.25 : 0),
    flowAt: () => [0, 0],
    flowSpeed: () => 0,
    swellAmp: () => 0.2,
  });
  queries.ripples = { height: (x, z) => 0.1 * Math.sin(x + z) };
  for (let x = -2; x < 9; x += 0.37) same(queries.heightAt(x, 1), queries.sample(x, 1).height, x);
  assert.equal(queries.heightAt(-1, 0), Number.NEGATIVE_INFINITY);
  const alone = pond((x) => x);
  alone.queries.heightAt(3, 0);
  assert.deepEqual(alone.reads, { depth: 1, flow: 0 });
  alone.queries.sample(3, 0);
  assert.deepEqual(alone.reads, { depth: 2, flow: 1 });
});

test("floater asks for the centre only when a point is dry, once per update", () => {
  const { queries } = pond((x) => 4 - x);
  let asked = 0;
  const water = {
    heightAt(x, z) {
      asked++;
      return queries.heightAt(x, z);
    },
  };
  const hull = new Floater(water, { radius: 1, tilt: 0.8, ease: 0.5 });
  const calls = (x) => {
    asked = 0;
    hull.update({ x, z: 0 }, 0);
    return asked;
  };
  assert.equal(calls(0), 4);
  assert.equal(calls(3.5), 5);
  const { y } = hull;
  // Wholly on land it rests at its last height.
  assert.equal(calls(20), 5);
  assert.equal(hull.y, y);
  assert.equal(calls(0), 4);
});
