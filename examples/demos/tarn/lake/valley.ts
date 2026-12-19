import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { meadow, sward } from "./meadow";
import { forest } from "./trees";

const { sin, cos, abs, max } = Math;
const rand = T.MathUtils.seededRandom;
const ramp = T.MathUtils.smoothstep;
function width(z: number) {
  return 10 + 14 * ramp(z, -43, -7) + 3 * sin(z * 0.18);
}
const centre = (z: number) =>
  2 * sin(z * 0.14) + 16 * ramp(-z, 34, 67) - 18 * ramp(-z, 72, 112) + 24 * ramp(-z, 112, 144);
export const course = (z: number) => T.MathUtils.lerp(1.6, centre(z), ramp(-z, 12, 31));
export const tangent = (z: number) => (course(z - 0.1) - course(z + 0.1)) * 5;
export function flow(x: number, z: number): [number, number] {
  const dx = tangent(z);
  const speed =
    ramp(-z, 18, 39) * ramp(-bed(x, z), 0, 1.2) * (1.94 - 1.55 * ramp(abs(x - course(z)), 0, 9));
  const v = speed / Math.hypot(1, dx);
  return [dx * v, -v];
}
export function bed(x: number, z: number) {
  const bank = abs(x - centre(z)) - width(z) + sin(0.59 * z) * 0.65;
  const beach = 3.13 - Math.hypot((x + 9) * 0.42, z - 24 + sin(x * 0.7) * 0.48);
  const shoal = -0.36 - Math.hypot((x + 5.6) * 0.34, (z - 38.6) * 0.48);
  const d = max(bank, beach, shoal, z - 52);
  // Roll distant banks into foothills below the alpine skyline.
  const slope = 1 - 0.72 * ramp(bank, 22, 56);
  return (
    slope *
    (max(-5, d * (0.17 + 0.6 * ramp(-d, 0, 3))) +
      max(0, bank) * (0.23 + 0.09 * sin(z * 0.3)) +
      0.04 * sin(x * 2) * cos(z * 2))
  );
}
// The mirror sees layer 3, and layer 4 as well on Ultra.
const MIRROR = 3,
  MIRROR_DETAIL = 4;
export type Quality = "low" | "medium" | "high" | "ultra";
/** What each tier spends on the valley. Ultra is the reference look. */
export const detail = {
  low: {
    near: 14,
    far: 44,
    mirror: 2,
    shadow: 1024,
    fine: false,
    ground: 2,
    glass: 4,
    veil: 2,
    grass: { tufts: 2.4, blades: 8, near: 6, far: 22 },
  },
  medium: {
    near: 22,
    far: 64,
    mirror: 1,
    shadow: 2048,
    fine: false,
    ground: 1,
    glass: 4,
    veil: 1,
    grass: { tufts: 4.2, blades: 10, near: 16, far: 45 },
  },
  high: {
    near: 28,
    far: 80,
    mirror: 0,
    shadow: 4096,
    fine: true,
    ground: 1,
    glass: 2,
    veil: 1,
    grass: { tufts: 5.5, blades: 14, near: 22, far: 60 },
  },
  ultra: {
    near: 34,
    far: 95,
    mirror: 0,
    shadow: 4096,
    fine: true,
    ground: 1,
    glass: 2,
    veil: 1,
    grass: { tufts: 7, blades: 16, near: 24, far: 70 },
  },
} as const;
function show(scene: T.Scene, mesh: T.Mesh, layer = MIRROR) {
  mesh.layers.enable(layer);
  scene.add(mesh);
}

// Let the chase, mirror and shadow cameras cull independently. Keep the seeded
// scatter order within each cell and include the whole transformed crown in bounds.
// Fine scatter casts no shadow and reaches the mirror only on its detail layer.
function showCells(scene: T.Scene, source: T.InstancedMesh, name: string, fine?: boolean) {
  const cells = new Map<string, number[]>();
  const matrix = new T.Matrix4();
  const colour = new T.Color();
  for (let i = 0; i < source.count; i++) {
    source.getMatrixAt(i, matrix);
    const key = `${Math.floor(matrix.elements[12] / 48)},${Math.floor(matrix.elements[14] / 48)}`;
    const group = cells.get(key) ?? [];
    group.push(i);
    cells.set(key, group);
  }
  for (const group of cells.values()) {
    const mesh = new T.InstancedMesh(source.geometry, source.material, group.length);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = fine !== false;
    group.forEach((id, i) => {
      source.getMatrixAt(id, matrix);
      mesh.setMatrixAt(i, matrix);
      source.getColorAt(id, colour);
      mesh.setColorAt(i, colour);
    });
    mesh.computeBoundingBox();
    mesh.boundingSphere = mesh.boundingBox?.getBoundingSphere(new T.Sphere()) ?? null;
    show(scene, mesh, fine === undefined ? MIRROR : MIRROR_DETAIL);
  }
}

// Split only the indices after computing normals across the entire valley.
// Adjacent tiles share their border vertices, including colour and lighting.
function showGround(scene: T.Scene, ground: T.PlaneGeometry, main: number, glass: number) {
  const { widthSegments: nx, heightSegments: nz } = ground.parameters;
  const indices = ground.index?.array;
  if (!indices) throw Error("Expected indexed valley terrain");
  const material = new T.MeshStandardMaterial({ vertexColors: true });
  const point = new T.Vector3();
  // The main view takes the full grid. The mirror only needs the lie of the
  // banks, so it draws its own copy with every `glass`-th vertex.
  for (const [step, layer] of main === glass
    ? [[main, -1]]
    : [
        [main, 0],
        [glass, MIRROR],
      ]) {
    const spanX = step === 1 ? 150 : 300,
      spanZ = step === 1 ? 172 : 344;
    for (let z = 0; z < nz; z += spanZ) {
      for (let x = 0; x < nx; x += spanX) {
        const width = Math.min(spanX, nx - x);
        const depth = Math.min(spanZ, nz - z);
        const tile = new T.BufferGeometry();
        const bounds = new T.Box3();
        const block = new Uint32Array((width / step) * (depth / step) * 6);
        let n = 0;
        for (let row = 0; row <= depth; row += step) {
          const first = (z + row) * (nx + 1) + x;
          for (let i = 0; i <= width; i += step) {
            bounds.expandByPoint(point.fromBufferAttribute(ground.attributes.position, first + i));
            if (row === depth || i === width) continue;
            if (step === 1) continue;
            const a = first + i,
              b = a + step * (nx + 1);
            block.set([a, b, a + step, b, b + step, a + step], n);
            n += 6;
          }
          if (step === 1 && row < depth) {
            const start = ((z + row) * nx + x) * 6;
            block.set(indices.subarray(start, start + width * 6), row * width * 6);
          }
        }
        tile.setIndex(new T.BufferAttribute(block, 1));
        for (const [name, attr] of Object.entries(ground.attributes)) tile.setAttribute(name, attr);
        tile.boundingBox = bounds;
        tile.boundingSphere = bounds.getBoundingSphere(new T.Sphere());
        const mesh = new T.Mesh(tile, material);
        mesh.name = "land";
        mesh.receiveShadow = true;
        if (layer > 0) mesh.layers.set(layer);
        else if (layer < 0) mesh.layers.enable(MIRROR);
        scene.add(mesh);
      }
    }
  }
}

function skyline(scene: T.Scene) {
  const dome = new T.SphereGeometry(410, 96, 96);
  const tint = [];
  for (let i = 0; i < dome.attributes.position.count; i++) {
    const y = dome.attributes.position.getY(i) / 410;
    const c = new T.Color("#ffc69e").lerp(new T.Color("#91abc9"), ramp(y, 0.215, 0.43));
    tint.push(c.r, c.g, c.b);
  }
  dome.setAttribute("color", new T.Float32BufferAttribute(tint, 3));
  const sky = new T.Mesh(
    dome,
    new T.MeshBasicMaterial({
      side: T.BackSide,
      vertexColors: true,
      fog: false,
      depthWrite: false,
    }),
  );
  // Last of the opaque draws: the dome only fills what the valley leaves open.
  sky.renderOrder = 1;
  show(scene, sky);
  // Broken spurs descend from each summit towards the water.
  for (let j = 0; j < 3; j++) {
    const depth = [344, 292, 248][j];
    const peaks = [
      [-0.76, 0.287],
      [-0.42, 0.32],
      [-0.06, 0.35],
      [0.14, 0.285],
      [0.51, 0.34],
      [0.86, 0.315],
    ];
    const g = new T.PlaneGeometry(3.6, 0.25, 580, 45).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const colors = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        v = p.getZ(i) + 0.125;
      const u = x + 0.032 * sin(v * 26 + 8 * x) + 0.006 * sin(v * 45 + x * 71) + j * 0.22;
      const h = max(...peaks.map(([a, b]) => b - abs(u - a) * 0.57), 0.21 + 0.024 * sin(u * 16));
      const ridge = h + 0.007 * sin(83 * u) + 0.005 * sin(135 * u) + rand() * 0.012;
      const y = ridge * (1 - j * 0.22) - v * 1.65 + v * 0.12 * cos(u * 52);
      const c = new T.Color([0x7792b6, 0x59749a, 0x3b5674][j]);
      if (y > 0.302 + 0.033 * cos(52 * u) + rand() * 0.018) c.lerp(new T.Color("#e0e6f5"), 0.73);
      c.lerp(new T.Color("#b6c9df"), 0.68 * (1 - ramp(y, 0.04, 0.24)));
      c.multiplyScalar(0.84 + 0.07 * sin(u * 94) + rand() * 0.16);
      colors.push(c.r, c.g, c.b);
      p.setXYZ(i, x * depth, y * depth, 43 - depth + v * depth);
    }
    g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    show(
      scene,
      new T.Mesh(
        g,
        new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false }),
      ),
    );
  }
  return sky;
}

// Where the sward grows: above the wet shingle and short of the deep forest.
function cover(x: number, z: number, y: number) {
  return ramp(y, 0.12, 0.38) * (1 - ramp(abs(x - centre(z)) - width(z), 18, 30));
}

export async function landscape(scene: T.Scene, quality: Quality, eye: T.Vector3, gpu: boolean) {
  const tier = detail[quality];
  rand(92);
  const sky = skyline(scene);
  const ground = new T.PlaneGeometry(156, 224, 600, 860).rotateX(-Math.PI / 2).translate(0, 0, -38);
  const p = ground.attributes.position;
  // Each vertex draws its grain now; its colour waits for the trees.
  const grain = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    p.setY(i, bed(p.getX(i), p.getZ(i)));
    grain[i] = rand();
  }
  const stone = new T.InstancedMesh(
    new T.DodecahedronGeometry(1),
    new T.MeshStandardMaterial({ flatShading: true }),
    14500,
  );
  const pebble = new T.InstancedMesh(stone.geometry, stone.material, 9500);
  const obj = new T.Object3D();
  // Grass keeps clear of the stones it would grow through.
  const rocks = new Map<string, number[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
  let n = 0,
    small = 0;
  for (let i = 0; i < stone.count; i++) {
    const near = i < 9500;
    const z = near ? 21 + rand() * 7 : 39 - 182 * rand();
    const x = near
      ? -18 + rand() * 20
      : centre(z) + (width(z) + rand() * 15 - 2) * (rand() < 0.5 ? 1 : -1);
    const y = bed(x, z);
    if (y < -0.48) continue;
    const r = near ? 0.026 + 0.085 * rand() ** 3 + 0.27 * rand() ** 100 : 0.12 + 1.54 * rand() ** 5;
    obj.position.set(x, y, z);
    obj.rotation.set(rand() * 0.5, rand() * 6, rand() * 0.36);
    obj.scale.set(r, r * (0.48 + rand() * 0.48), r * 0.85);
    obj.updateMatrix();
    const colour = new T.Color([0x928785, 0x6a6665, 0x565860, 0x857867][i % 4]);
    // Shingle lies on the bare beach, not in the turf of the spit.
    if (r < 0.1 && cover(x, z, y) > 0.5) continue;
    if (r >= 0.1)
      for (let gx = Math.floor((x - r) / 2); gx <= Math.floor((x + r) / 2); gx++)
        for (let gz = Math.floor((z - r) / 2); gz <= Math.floor((z + r) / 2); gz++) {
          const key = `${gx},${gz}`;
          const list = rocks.get(key) ?? [];
          list.push(x, z, r * r * 0.9);
          rocks.set(key, list);
        }
    // Beach shingle under a hand across is fine scatter.
    const heap = r < 0.1 ? pebble : stone;
    const slot = r < 0.1 ? small++ : n++;
    heap.setMatrixAt(slot, obj.matrix);
    heap.setColorAt(slot, colour);
  }
  stone.count = n;
  pebble.count = small;
  showCells(scene, stone, "stone");
  showCells(scene, pebble, "stone", tier.fine);
  // The retired fir kit drew 252 numbers from the scatter stream.
  for (let i = 0; i < 252; i++) rand();
  const woods = forest(scene, tier, MIRROR);
  const trunks: number[] = [];
  const colour = new T.Color();
  for (let i = 0; i < 2070; i++) {
    const z = 32 - 174 * rand();
    const x = centre(z) + (width(z) + 3 + rand() * 30) * (i % 2 ? 1 : -1);
    const h = 2.8 + rand() * 6;
    obj.position.set(x, bed(x, z) - 0.02 * h, z);
    obj.rotation.set(0, rand() * 6, 0.09 * (rand() - 0.5));
    // Tall firs in a stand grow slimmer than the saplings at its edge.
    obj.scale.set(h * (1.22 - 0.03 * h), h * 1.12, h * (1.22 - 0.03 * h));
    obj.updateMatrix();
    woods.plant("fir", i % 3, obj.matrix, colour.setScalar(0.68 + rand() * 0.7));
    trunks.push(x, z);
  }
  // Young firs crowd the outer gravel bars and the spit, eight draws a tree.
  for (let i = 0; i < 492; i++) rand();
  for (let i = 0; i < 90; i++) {
    const z = i < 4 ? 24 + rand() * 1.8 : 24 - 152 * rand();
    const x = i < 4 ? -13 + rand() * 5 : centre(z) + (width(z) + 3 + rand() * 5) * (i % 2 ? 1 : -1);
    const h = i < 4 ? 2.2 + rand() * 1.6 : 2.6 + rand() * 4.4;
    obj.position.set(x, bed(x, z) - 0.02 * h, z);
    obj.rotation.set(0, rand() * 6, 0.09 * (rand() - 0.5));
    const girth = 1.22 - 0.03 * h + 0.12 * (rand() - 0.5);
    obj.scale.set(h * girth, h * 1.12, h * girth);
    obj.updateMatrix();
    woods.plant("fir", i % 3, obj.matrix, colour.setScalar(0.72 + rand() * 0.6));
    rand();
    trunks.push(x, z);
  }
  // More firs between them along the banks, from their own stream.
  let seed = 53;
  const own = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 44; i++) {
    const z = 20 - 150 * own();
    const x = centre(z) + (width(z) + 2.5 + own() * 8) * (i % 2 ? 1 : -1);
    const h = 3 + own() * 3.4;
    obj.position.set(x, bed(x, z) - 0.02 * h, z);
    obj.rotation.set(0, own() * 6, 0.09 * (own() - 0.5));
    obj.scale.set(h * (1.22 - 0.03 * h), h * 1.12, h * (1.22 - 0.03 * h));
    obj.updateMatrix();
    woods.plant("fir", (i + 1) % 3, obj.matrix, colour.setScalar(0.7 + own() * 0.6));
    trunks.push(x, z);
  }
  woods.grow();
  // The retired scrub drew from the stream as well. Replay it so the mist keeps its sheets.
  for (let i = 0; i < 5500; i++) {
    const z = i < 2400 ? 21 + 6 * rand() : 32 - 157 * rand();
    const x = i < 2400 ? -16 + rand() * 14 : centre(z) + (width(z) + rand() * 5) * (i % 2 ? 1 : -1);
    if (bed(x, z) >= 0.136) for (let k = 0; k < 4; k++) rand();
  }

  // Shade under the firs: the sward thins and the floor darkens to moss.
  const stand = new Map<string, number[]>();
  for (let i = 0; i < trunks.length; i += 2) {
    const key = cell(trunks[i], trunks[i + 1]);
    const list = stand.get(key) ?? [];
    list.push(trunks[i], trunks[i + 1]);
    stand.set(key, list);
  }
  function shade(x: number, z: number) {
    let sum = 0,
      trunk = false;
    for (let gx = Math.floor(x / 2) - 2; gx <= Math.floor(x / 2) + 2; gx++)
      for (let gz = Math.floor(z / 2) - 2; gz <= Math.floor(z / 2) + 2; gz++) {
        const list = stand.get(`${gx},${gz}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k += 2) {
          const d = Math.hypot(list[k] - x, list[k + 1] - z);
          sum += max(0, 1 - d / 3.4) * 0.75;
          trunk ||= d < 0.4;
        }
      }
    return trunk ? -1 : Math.min(1, sum);
  }
  const shingle = new T.Color("#9a918b"),
    moss = new T.Color().setRGB(0.045, 0.075, 0.03, T.LinearSRGBColorSpace),
    turf = new T.Color();
  // Blades wear the sward colour. The ground turns to it a little below the
  // first tufts, so the fringe reads as turf thinning onto shingle.
  function tint(x: number, z: number, dark: number, out: T.Color) {
    return sward(x, z, out).lerp(
      moss,
      0.6 * dark + 0.4 * ramp(abs(x - centre(z)) - width(z), 14, 40),
    );
  }
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const turfed = ramp(y, 0.07, 0.26);
    colour.copy(shingle).lerp(tint(x, z, y > 0.07 ? max(0, shade(x, z)) : 0, turf), turfed);
    colour.multiplyScalar(T.MathUtils.lerp(0.66 + 0.4 * grain[i], 0.93 + 0.14 * grain[i], turfed));
    colour.toArray(colors, i * 3);
  }
  ground.setAttribute("color", new T.BufferAttribute(colors, 3));
  ground.computeVertexNormals();
  showGround(scene, ground, tier.ground, tier.glass);

  // Carpet grass on the banks and the spit, from its own stream.
  const { tufts: density } = tier.grass;
  const step = 1 / Math.sqrt(density);
  seed = 211;
  const tufts: number[] = [];
  const normal = new T.Vector3();
  for (let z = -148; z < 50; z += step) {
    const span = width(z) + 30;
    for (let x = max(-77, centre(z) - span); x < Math.min(77, centre(z) + span); x += step) {
      const px = x + (own() - 0.5) * step,
        pz = z + (own() - 0.5) * step;
      const y = bed(px, pz);
      if (y < 0.1) continue;
      const dark = shade(px, pz);
      if (dark < 0 || own() > cover(px, pz, y) * (1 - 0.65 * dark)) continue;
      const near = rocks.get(cell(px, pz));
      let clear = true;
      for (let k = 0; near && k < near.length; k += 3)
        clear &&= (near[k] - px) ** 2 + (near[k + 1] - pz) ** 2 > near[k + 2];
      if (!clear) continue;
      tint(px, pz, dark, colour);
      const e = 0.15;
      normal
        .set(bed(px - e, pz) - bed(px + e, pz), 2 * e, bed(px, pz - e) - bed(px, pz + e))
        .normalize();
      tufts.push(px, y, pz, 0.8 + 0.45 * own(), colour.r, colour.g, colour.b, own());
      tufts.push(normal.x, normal.y, normal.z);
    }
  }
  const grass = await meadow(scene, new Float32Array(tufts), tier.grass, eye, gpu);
  // A soft bank of drifting mist at each change in elevation.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Missing canvas");
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "white");
  grad.addColorStop(1, "transparent");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const veil = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(canvas),
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    color: 0xc4d0df,
    fog: false,
  });
  // Each bank is one draw. Its sheets share a colour, so their order within
  // the bank does not change the blend.
  const banks = new T.Group();
  for (const [z, y, h] of [
    [11, 0.5, 2],
    [-18, 1, 5],
    [-44, 5, 9],
    [-72, 14, 13],
  ]) {
    const sheets = [];
    for (let i = 0; i < 19; i++) {
      const sheet = new T.PlaneGeometry(32 + rand() * 16, h * (1 + rand()));
      sheet.translate(
        i * 7 - 63 + (z > -50 ? (i < 9 ? -11 : 11) : 0),
        rand() * 0.3 * h,
        rand() * 4,
      );
      if (i % tier.veil === 0) sheets.push(sheet);
    }
    const bank = new T.Mesh(mergeGeometries(sheets), veil);
    bank.position.set(0, y, z);
    bank.layers.enable(MIRROR);
    banks.add(bank);
  }
  scene.add(banks);
  const morningSky = new T.Color("#81d4ff"),
    white = new T.Color(0xffffff);
  return (time: number, morning: number, wind: number, windDirDeg: number) => {
    veil.opacity = 0.14 * tier.veil * (1 - morning);
    sky.material.color.lerpColors(white, morningSky, morning);
    banks.position.x = 3 * sin(time * 0.09);
    woods.update(eye);
    grass(time, wind, windDirDeg);
  };
}
