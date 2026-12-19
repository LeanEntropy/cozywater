import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Four padded quadrants: sawn boards, bark, end grain and plain fittings.
// Local seed so prop loading never advances the landscape or film RNG.
function timberMap() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable for timber");
  let seed = 143;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 1024, 1024);
  for (const bark of [false, true]) {
    ctx.save();
    if (bark) ctx.translate(512, 0);
    ctx.beginPath();
    ctx.rect(0, 0, 512, 512);
    ctx.clip();
    ctx.fillStyle = bark ? "#76442e" : "#cb9058";
    ctx.fillRect(0, 0, 512, 512);
    if (bark) {
      ctx.translate(512, 0);
      ctx.rotate(Math.PI / 2);
    }
    for (let i = 0; i < 430; i++) {
      const x = rand() * 700 - 200,
        y = rand() * 512,
        len = 35 + rand() * 310;
      const bend = (rand() - 0.5) * (bark ? 40 : 15);
      const width = (bark ? 17 : 6) * rand() ** 2 + 0.8;
      ctx.fillStyle = rand() < 0.46 ? "rgba(255,209,135,.19)" : "rgba(43,19,17,.28)";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + len * 0.6, y + bend, x + len, y + bend * 0.4);
      ctx.quadraticCurveTo(x + len * 0.56, y + bend + width * 2, x, y);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.translate(256, 768);
  ctx.fillStyle = "#613c2d";
  ctx.fillRect(-256, -256, 512, 512);
  for (let i = 11; i >= 1; i--) {
    ctx.beginPath();
    ctx.ellipse(9 - i, -7, 19 * i, 19.6 * i, 0.35, 0, 2 * Math.PI);
    ctx.fillStyle = i === 1 ? "#8a5031" : i % 2 ? "#cb8e56" : "#bc7f49";
    ctx.fill();
    ctx.strokeStyle = "#96572e";
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  for (const angle of [0.6, 2.1, 3.7]) {
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(220, -6);
    ctx.lineTo(160, 3);
    ctx.lineTo(90, 0);
    ctx.lineTo(220, 12);
    ctx.fillStyle = "#623622";
    ctx.fill();
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

let map: T.CanvasTexture | undefined;
class Timber {
  parts: T.BufferGeometry[] = [];
  add(geometry: T.BufferGeometry, tile: number, tint: number, x: number, y: number, z: number) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const uv = g.getAttribute("uv");
    const colors = new T.BufferAttribute(new Float32Array(uv.count * 3), 3);
    const c = new T.Color(tint);
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i);
      uv.setXY(i, (tile % 2) * 0.5 + 0.025 + 0.45 * u, (tile < 2 ? 0.5 : 0) + 0.025 + 0.45 * v);
      colors.setXYZ(i, c.r, c.g, c.b);
    }
    g.setAttribute("color", colors);
    this.parts.push(g.translate(x, y, z));
  }
  trunk(x: number, z: number, r: number, end: number, length: number, tint: number) {
    this.add(
      new T.CylinderGeometry(end, r, length, 16, 1, true).rotateX(Math.PI / 2),
      1,
      tint,
      x,
      0,
      z,
    );
    for (const side of [-1, 1]) {
      const cap = new T.CircleGeometry(side > 0 ? end : r, 16)
        .rotateZ((Math.round(x * 20) * Math.PI) / 8)
        .rotateY(side > 0 ? 0 : Math.PI);
      this.add(cap, 2, tint, x, 0, z + (side * length) / 2);
    }
  }
  mesh() {
    map ??= timberMap();
    return new T.Mesh(
      mergeGeometries(this.parts),
      new T.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.78 }),
    );
  }
}

export function raft() {
  const m = new Timber();
  for (let i = -2; i <= 2; i++) {
    const x = 0.31 * i;
    m.trunk(
      x,
      0.013 * Math.sin(i * 3.8),
      0.153,
      0.153,
      2.04 + 0.04 * Math.cos(i * 4),
      i % 2 ? 0xe8ded0 : 0xffffff,
    );
    for (const side of [-1, 1]) {
      for (let j = -1; j <= 1; j++) {
        m.add(
          new T.TorusGeometry(0.156, 0.018, 7, 24).rotateY(0.055 * i),
          3,
          j ? 0xc49259 : 0xe4ba80,
          x,
          0,
          side * (0.82 + j * 0.035),
        );
      }
    }
    const z = 0.29 * i;
    const board = new RoundedBoxGeometry(1.51 - 0.018 * Math.abs(i), 0.075, 0.282, 2, 0.012);
    const uv = board.getAttribute("uv");
    for (let k = 0; k < uv.count; k++) uv.setY(k, (uv.getY(k) + i + 2) / 5);
    m.add(board, 0, [0xe5d7cb, 0xfff8ea, 0xf4e7d7, 0xe5cfba, 0xfff4e2][i + 2], 0, 0.17, z);
    for (const side of [-1, 1]) {
      m.add(new T.CylinderGeometry(0.017, 0.02, 0.008, 8), 3, 0x594131, side * 0.62, 0.208, z);
    }
  }
  return m.mesh();
}

export function driftwood() {
  const m = new Timber();
  m.trunk(0, 0, 0.33, 0.27, 2.6, 0xe2d9d1);
  m.add(
    new T.CylinderGeometry(0.09, 0.15, 0.5, 10, 1, true).rotateZ(-0.55),
    1,
    0xf4e0cb,
    0.16,
    0.29,
    -0.48,
  );
  m.add(
    new T.CircleGeometry(0.09, 10).rotateX(-Math.PI / 2).rotateZ(-0.55),
    2,
    0xffedcf,
    0.16 + 0.25 * Math.sin(0.55),
    0.29 + 0.25 * Math.cos(0.55),
    -0.48,
  );
  return m.mesh();
}
