import * as THREE from "three";
import { G, SWELL, type Wave, waveQ } from "./params.js";

/** What stays the same for one wave during a call. */
interface Term {
  k: number;
  cx: number;
  cz: number;
  /** angle travelled by the time t */
  turn: number;
  phase: number;
  height: number;
  /** horizontal displacement along x and z, and the speed of the water */
  dx: number;
  dz: number;
  speed: number;
}
// Reused by every call, and as long as the longest list of waves so far.
const terms: Term[] = [];

/** Gerstner height at a world (x, z) for a given amplitude scale (four fixed-point steps for
 * the horizontal displacement; measured against the shader: <= 0.5 cm, test/parity). */
export function swellHeight(
  x: number,
  z: number,
  t: number,
  ampScale: number,
  waves: readonly Wave[] = SWELL,
  orbit?: THREE.Vector2,
): number {
  if (ampScale <= 0) return 0;
  let n = 0;
  for (const w of waves) {
    let c = terms[n];
    if (!c) {
      c = { k: 0, cx: 0, cz: 0, turn: 0, phase: 0, height: 0, dx: 0, dz: 0, speed: 0 };
      terms[n] = c;
    }
    n++;
    const k = (2 * Math.PI) / w.length;
    const r = THREE.MathUtils.degToRad(w.dirDeg);
    const root = Math.sqrt(G * k);
    const Q = waveQ(k, w.amp);
    c.k = k;
    c.cx = Math.cos(r);
    c.cz = Math.sin(r);
    c.turn = root * t;
    c.phase = w.phase;
    c.height = w.amp * ampScale;
    // The order of these products decides the last digit.
    c.dx = Q * c.height * c.cx;
    c.dz = Q * c.height * c.cz;
    c.speed = Q * w.amp * ampScale * root;
  }
  let px = x;
  let pz = z;
  for (let it = 0; it < 4; it++) {
    let dx = 0;
    let dz = 0;
    for (let i = 0; i < n; i++) {
      const c = terms[i] as Term;
      const cos = Math.cos(c.k * (c.cx * px + c.cz * pz) - c.turn + c.phase);
      dx += c.dx * cos;
      dz += c.dz * cos;
    }
    px = x - dx;
    pz = z - dz;
  }
  let y = 0;
  for (let i = 0; i < n; i++) {
    const c = terms[i] as Term;
    const sin = Math.sin(c.k * (c.cx * px + c.cz * pz) - c.turn + c.phase);
    if (orbit) {
      const speed = c.speed * sin;
      orbit.x += speed * c.cx;
      orbit.y += speed * c.cz;
    }
    y += c.height * sin;
  }
  return y;
}
