import assert from "node:assert/strict";
import { test } from "vitest";
import {
  LAP_REACH,
  LAP_ROUND,
  lapHeight,
  lapOval,
  lapRound,
  lapSea,
  lapSpacing,
  lapWay,
} from "../src/core/lapping.ts";
import { makeWall as placeWall, obstacles, WallSet } from "../src/core/outline.ts";
import { wallHeight, wallUniforms } from "../src/core/walls.ts";

const polygon = (n, r) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i * 2 * Math.PI) / n;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
const ROUGH = 0.3;
/** Lets waves of a size (significant amplitude, m) reach a wall. */
const meet = (wall, size) =>
  Object.assign(wall, { sea: lapSea(wall.radius, wall.reflect, !wall.points.length, size, wall.life) });
const makeWall = (input) => meet(placeWall(input), ROUGH);
const still = { amp: 0, dirDeg: 0 };
const height = (walls, x, z, t, depth = 5) => wallHeight(walls, x, z, depth, t, still, 0, t / 2);
const toOutline = ({ points }, x, z) =>
  Math.min(
    ...points.map(([ax, az], i) => {
      const [bx, bz] = points[(i + 1) % points.length];
      const [ex, ez] = [bx - ax, bz - az];
      const q = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
      return Math.hypot(x - ax - ex * q, z - az - ez * q);
    }),
  );
const way = (wall, x, z) =>
  lapWay(toOutline(wall, x, z), lapRound(wall.oval, x, z), lapSpacing(wall.radius));

test("outlines and boxes are checked and placed in the world", () => {
  const bad = [
    { outline: [[0, 0]] },
    { outline: [[0, 0], [1, 0], [2, 0]] },
    { outline: [[0, 0], [1, 1], [1, 0], [0, 1]] },
    { outline: [[0, 0], [1, 0], [Number.NaN, 1]] },
    { outline: polygon(65, 3) },
    { halfWidth: 0, halfLength: 1 },
    { halfWidth: 1, halfLength: 1, reflect: 2 },
    { halfWidth: 1, halfLength: 1, x: Number.POSITIVE_INFINITY },
    { halfWidth: 1, halfLength: 1, outline: polygon(3, 1) },
  ];
  for (const input of bad) assert.throws(() => makeWall(input), /Invalid obstacle/);
  const box = makeWall({ halfWidth: 1, halfLength: 3, x: 5, z: -2, yaw: Math.PI / 2 });
  assert.equal(box.reflect, 0.5);
  assert.ok(Math.abs(Math.max(...box.points.map((p) => p[0])) - 8) < 1e-9);
  assert.ok(Math.abs(Math.max(...box.points.map((p) => p[1])) + 1) < 1e-9);
  // Either order of the corners gives the same wall.
  const hexagon = polygon(6, 3);
  const a = makeWall({ outline: hexagon });
  const b = makeWall({ outline: [...hexagon].reverse() });
  assert.ok(Math.abs(height([a], 4, 1, 3) - height([b], 4, 1, 3)) < 1e-12);
});

test("a wall leaves with its handle and strength 0 leaves the water still", () => {
  const walls = new WallSet();
  assert.equal(height(walls, 3.5, 0, 1), 0);
  const handle = walls.add({ outline: polygon(6, 3) });
  assert.equal(height(walls, 3.5, 0, 1), 0); // no waves yet
  walls.meet(() => ROUGH, 1);
  const version = walls.version;
  assert.notEqual(height(walls, 3.5, 0, 1), 0);
  handle.remove();
  assert.equal(walls.size, 0);
  assert.ok(walls.version > version);
  assert.equal(height(walls, 3.5, 0, 1), 0);
  handle.remove();
  assert.equal(walls.version, version + 1);
  walls.add({ outline: polygon(6, 3), reflect: 0 });
  walls.meet(() => ROUGH, 1);
  assert.ok(Math.abs(height(walls, 3.5, 0, 1)) < 1e-12);
});

test("water laps on the sides of a wall, dies out further away and in the dry", () => {
  const wall = makeWall({ outline: polygon(6, 3) });
  const side = 3 * Math.cos(Math.PI / 6);
  // Straight out from the middle of a side.
  const swing = (d, depth) => {
    const all = Array.from({ length: 200 }, (_, i) =>
      height([wall], 0, side + d, i * 0.05, depth),
    );
    return Math.max(...all) - Math.min(...all);
  };
  assert.ok(swing(0.01) > 0.15 && swing(0.01) < 0.4);
  assert.ok(swing(0.6) > 0.01 && swing(0.6) < swing(0.01));
  assert.ok(swing(2.5) < 0.001);
  assert.equal(swing(3 - side + lapSpacing(3) * LAP_REACH + 0.5), 0);
  assert.equal(swing(0.01, 0), 0);
});

test("ringLife sets how far rings go, from the default to the longest", () => {
  const outline = polygon(6, 3);
  const range = (input) => makeWall(input).sea.range;
  assert.equal(range({ outline, ringLife: 1 }), range({ x: 0, z: 0, radius: 3, reflect: 0.5 }));
  assert.ok(Math.abs(range({ outline }) - 0.35 * range({ outline, ringLife: 1 })) < 1e-9);
  for (const ringLife of [0, 1.1, NaN])
    assert.throws(() => makeWall({ outline, ringLife }), /ringLife/);
});

test("ovals follow the outline's spread, turn with it and fit any starting corner", () => {
  const round = lapOval(polygon(6, 3));
  assert.ok(Math.hypot(round.fx, round.fz) < 1e-3);
  const { oval } = makeWall({ halfWidth: 1, halfLength: 4, x: 7, z: 3, yaw: 0.6 });
  assert.ok(Math.hypot(oval.x - 7, oval.z - 3) < 1e-9);
  assert.ok(Math.abs(oval.half - 8 / Math.sqrt(3)) < 1e-9);
  assert.ok(Math.abs(oval.fx * Math.cos(0.6) - oval.fz * Math.sin(0.6)) < 1e-6);
});

test("a ring starts as the outline and leaves as a circle, always moving out", () => {
  const spread = (wall, s) => {
    const radii = [];
    for (let i = 0; i < 72; i++) {
      const [dx, dz] = [Math.cos((i * Math.PI) / 36), Math.sin((i * Math.PI) / 36)];
      let far = 40;
      let near = 0;
      for (let k = 0; k < 50; k++) {
        const mid = (far + near) / 2;
        if (!inside(wall, mid * dx, mid * dz) && way(wall, mid * dx, mid * dz) > s)
          far = mid;
        else near = mid;
      }
      radii.push(near);
    }
    return Math.max(...radii) / Math.min(...radii);
  };
  const hexagon = makeWall({ outline: polygon(6, 3) });
  assert.ok(spread(hexagon, 0.05) > 1.12);
  assert.ok(spread(hexagon, 2) < spread(hexagon, 1));
  assert.ok(spread(hexagon, 3.2) < 1.005);
  const box = makeWall({ halfWidth: 1, halfLength: 4 });
  assert.ok(spread(box, 0.05) > 3.5);
  assert.ok(spread(box, 4) < 1.45);

  const L = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 6], [0, 6]];
  const shapes = [
    { outline: polygon(6, 3) },
    { outline: polygon(3, 2) },
    { outline: L },
    { halfWidth: 0.15, halfLength: 0.15 },
    { halfWidth: 1, halfLength: 5 },
    { halfWidth: 1, halfLength: 12, yaw: 0.7 },
  ];
  for (const shape of shapes) {
    const wall = makeWall(shape);
    const size = lapSpacing(wall.radius);
    for (const [i, [ax, az]] of wall.points.entries()) {
      const [bx, bz] = wall.points[(i + 1) % wall.points.length];
      const length = Math.hypot(bx - ax, bz - az);
      for (const along of [0.1, 0.5, 0.9]) {
        let last = 0;
        for (let d = size / 20; d < size * LAP_ROUND * 1.3; d += size / 20) {
          const x = ax + (bx - ax) * along + (d * (bz - az)) / length;
          const z = az + (bz - az) * along - (d * (bx - ax)) / length;
          if (toOutline(wall, x, z) < d - 1e-6) break; // another side is nearer
          const s = way(wall, x, z);
          assert.ok(s > last, `${JSON.stringify(shape)} side ${i} at ${d.toFixed(2)} m`);
          last = s;
        }
      }
    }
  }
});

test("a circle laps like a many-sided outline and sends no waves back", () => {
  const circle = makeWall({ x: 0, z: 0, radius: 1, reflect: 0.5 });
  const outline = makeWall({ outline: polygon(64, 1) });
  outline.sea = circle.sea; // an outline gives part of it to the waves it sends back
  for (let r = 1.05; r < 4; r += 0.13)
    assert.ok(Math.abs(height([circle], r * 0.6, r * 0.8, 3) - height([outline], r * 0.6, r * 0.8, 3)) < 0.003);
  assert.equal(wallHeight([circle], 1.5, 0.4, 5, 3, { amp: 0.3, dirDeg: 0 }, 0.2, 1.5), height([circle], 1.5, 0.4, 3));
  assert.equal(wallUniforms([circle]).edges.length, 1);
  assert.equal(wallUniforms([]).edges.length, 0);
});

test("only a circle with reflect joins the walls, and it keeps its contact foam", () => {
  const contacts = new Set();
  const round = (input) => {
    contacts.add(input);
    return { remove: () => contacts.delete(input) };
  };
  const walls = new WallSet();
  const add = obstacles(round, walls);
  const post = { x: 1, z: 2, radius: 0.2 };
  add(post);
  assert.deepEqual([contacts.size, walls.size, walls.version], [1, 0, 0]);
  const handle = add({ ...post, reflect: 0.5 });
  assert.deepEqual([contacts.size, walls.size], [2, 1]);
  handle.remove();
  assert.deepEqual([contacts.size, walls.size], [1, 0]);
  for (const bad of [{ reflect: 2 }, { reflect: 1, radius: 0 }, { reflect: 1, x: Number.NaN }])
    assert.throws(() => add({ ...post, ...bad }), /Invalid obstacle/);
  assert.deepEqual([contacts.size, walls.size], [1, 0]);
});

/** High-to-low difference (m) beside a wall and how far (m) its rings are higher than 0.1 mm. */
const measure = (wall) => {
  const { radius, sea } = wall;
  let most = 0;
  let reach = 0;
  for (let d = 0.01; d < 12; d += 0.03) {
    const s = lapWay(d, d, sea.spacing);
    const all = Array.from({ length: 80 }, (_, i) =>
      lapHeight(radius + d, 0, i / 8, i / 16, s, sea),
    );
    const swing = Math.max(...all) - Math.min(...all);
    most = Math.max(most, swing);
    if (swing > 1e-4) reach = d;
  }
  return { most, reach };
};

test("ripples are 0 in still water and grow in proportion to small waves", () => {
  for (const input of [{ x: 0, z: 0, radius: 0.19, reflect: 0.5 }, { outline: polygon(6, 3) }]) {
    const wall = placeWall(input);
    const at = (size) => measure(meet(wall, size));
    assert.deepEqual(at(0), { most: 0, reach: 0 });
    // Twice the difference between high and low water, twice the ripple.
    const [one, two, four] = [at(0.0005).most, at(0.001).most, at(0.002).most];
    assert.ok(one > 0);
    assert.ok(Math.abs(two / one - 2) < 0.05 && Math.abs(four / two - 2) < 0.05);
    let last = at(0);
    for (const size of [0.01, 0.02, 0.04, 0.08, 0.16, 0.32]) {
      const next = at(size);
      assert.ok(next.most > last.most, `height at ${size}`);
      assert.ok(next.reach >= last.reach, `reach at ${size}`);
      last = next;
    }
  }
});

test("rings keep moving out without a jump while the waves change", () => {
  for (const [from, to] of [[0.02, 0.4], [0.4, 0.02]]) {
    const walls = new WallSet();
    walls.add({ outline: polygon(6, 3) });
    walls.meet(() => from, 1);
    const [wall] = walls;
    const dt = 1 / 60;
    let cycles = 0;
    // Follows one crest: its way out in rings equals the cycles since it left the wall.
    const place = () => {
      let [near, far] = [0, 40];
      for (let k = 0; k < 60; k++) {
        const mid = (near + far) / 2;
        if (lapWay(mid, mid, wall.sea.spacing) < cycles) near = mid;
        else far = mid;
      }
      return near;
    };
    let last = place();
    for (let i = 0; i < 60 * 12; i++) {
      walls.meet(() => to, dt);
      cycles += dt / 6;
      const next = place();
      assert.ok(next > last && next - last < 0.02, `${from} to ${to}, frame ${i}`);
      last = next;
    }
  }
});

test("the rings of neighbours join without a step", () => {
  const pair = [-1.2, 1.2].map((x) => makeWall({ halfWidth: 0.3, halfLength: 0.3, x }));
  let last = height(pair, -0.88, 0.4, 2);
  for (let x = -0.88; x < 0.88; x += 0.002) {
    const y = height(pair, x, 0.4, 2);
    assert.ok(Math.abs(y - last) < 0.004);
    last = y;
  }
  const swapped = [...pair].reverse();
  assert.ok(Math.abs(height(pair, 0.1, 0.5, 2) - height(swapped, 0.1, 0.5, 2)) < 1e-9);
});

function inside({ points }, x, z) {
  let odd = false;
  for (const [i, [ax, az]] of points.entries()) {
    const [bx, bz] = points[(i + 1) % points.length];
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) odd = !odd;
  }
  return odd;
}
