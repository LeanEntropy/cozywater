import * as T from "three";

// Free paddling for the player. No route: the vessel goes where it is
// pointed, eases in and out of speed and turns with a little inertia.
// `room(x, z)` is positive in open water and negative inside the shore,
// rocks or the invisible edge of the playable water.
export interface HelmOptions {
  speed: number;
  reverse: number;
  accel: number;
  drag: number;
  turn: number;
  room: (x: number, z: number) => number;
}
export class Helm {
  speed = 0;
  spin = 0;
  vx = 0;
  vz = 0;
  constructor(
    readonly options: HelmOptions,
    public x = 0,
    public z = 0,
    // three.js yaw: the bow points along (-sin, -cos).
    public heading = 0,
  ) {}
  set(x: number, z: number, heading: number) {
    Object.assign(this, { x, z, heading, speed: 0, spin: 0, vx: 0, vz: 0 });
  }
  step(dt: number, forward: number, turn: number, current: { x: number; z: number } = ZERO) {
    if (!dt) return this;
    const o = this.options;
    const target = forward > 0 ? forward * o.speed : forward * o.reverse;
    const rate = forward ? o.accel : o.drag;
    this.speed = T.MathUtils.damp(this.speed, target, rate, dt);
    // A paddled raft still pivots when stopped, but turns best under way.
    const grip = 0.45 + 0.55 * Math.min(1, Math.abs(this.speed) / o.speed);
    this.spin = T.MathUtils.damp(this.spin, -turn * o.turn * grip, 4.5, dt);
    this.heading += this.spin * dt;
    const vx = -Math.sin(this.heading) * this.speed + current.x;
    const vz = -Math.cos(this.heading) * this.speed + current.z;
    const x = this.x + vx * dt,
      z = this.z + vz * dt;
    // Away from the shore, rocks and edge at the current spot.
    const e = 0.05;
    const gx = o.room(this.x + e, this.z) - o.room(this.x - e, this.z);
    const gz = o.room(this.x, this.z + e) - o.room(this.x, this.z - e);
    const g = Math.hypot(gx, gz) || 1;
    const nx = gx / g,
      nz = gz / g;
    if (o.room(x, z) > 0) {
      this.x = x;
      this.z = z;
    } else {
      // Glance along whatever it bumps into, losing the head-on part of
      // the speed, instead of sticking to it.
      const into = Math.min(0, vx * nx + vz * nz);
      const sx = this.x + (vx - nx * into) * dt,
        sz = this.z + (vz - nz * into) * dt;
      const glance = Math.abs(into) / (Math.hypot(vx, vz) || 1);
      if (o.room(sx, sz) > 0) {
        this.x = sx;
        this.z = sz;
      }
      this.speed *= 1 - Math.min(1, dt * 6 * glance);
    }
    // Nudge back out if the shore or edge ever overlaps the hull.
    const inside = o.room(this.x, this.z);
    if (inside < 0) {
      const push = Math.min(-inside, dt * 2) + 1e-3;
      this.x += nx * push;
      this.z += nz * push;
    }
    this.vx = vx;
    this.vz = vz;
    return this;
  }
}
const ZERO = { x: 0, z: 0 };

// Distance outside a circle, less the hull radius.
export function clearOf(circles: number[][], hull: number, x: number, z: number) {
  let room = Infinity;
  for (const [cx, cz, r = 0] of circles)
    room = Math.min(room, Math.hypot(x - cx, z - cz) - r - hull);
  return room;
}

// Third-person camera behind the vessel. It trails the heading so turns
// read smoothly; the mouse look adds its own yaw and tilt on top.
export function chase(
  camera: T.PerspectiveCamera,
  o: {
    distance: number;
    height: number;
    aim: number;
    ahead: number;
    floor?: (x: number, z: number) => number;
  },
) {
  let heading: number | undefined;
  const at = new T.Vector3();
  const eye = new T.Vector3();
  return (dt: number, x: number, y: number, z: number, bow: number, yaw: number, tilt: number) => {
    if (heading === undefined || !dt) heading = bow;
    else
      heading +=
        Math.atan2(Math.sin(bow - heading), Math.cos(bow - heading)) * (1 - Math.exp(-dt * 2.6));
    const angle = heading + yaw;
    const lift = T.MathUtils.clamp(Math.atan2(o.height, o.distance) + tilt, -0.05, 1.35);
    const reach = Math.hypot(o.height, o.distance);
    at.set(x - Math.sin(heading) * o.ahead, y + o.aim, z - Math.cos(heading) * o.ahead);
    eye.set(
      x + Math.sin(angle) * Math.cos(lift) * reach,
      y + Math.sin(lift) * reach,
      z + Math.cos(angle) * Math.cos(lift) * reach,
    );
    if (o.floor) eye.y = Math.max(eye.y, o.floor(eye.x, eye.z) + 0.6);
    if (!dt || camera.position.distanceToSquared(eye) > 400) camera.position.copy(eye);
    else camera.position.lerp(eye, 1 - Math.exp(-dt * 8));
    camera.lookAt(at);
  };
}
