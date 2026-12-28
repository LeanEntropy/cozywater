// A closed course: a straight, a hairpin, a figure eight, another hairpin and a stop.
const STEP = 0.25;
/** The boat steers for a point this far ahead on the course (m). */
const LEAD = 2.2;
const SPEED_UP = 2.4;
const BRAKE = 2.6;
const REST_S = 2;

const course: [x: number, z: number][] = [];
let [x, z, heading] = [-4, 8, 0];
/** Go on for a distance, turning by an angle on the way. */
function go(length: number, turn = 0) {
  const steps = Math.round(length / STEP);
  for (let i = 0; i < steps; i++) {
    course.push([x, z]);
    heading += turn / steps / 2;
    x += (Math.cos(heading) * length) / steps;
    z += (Math.sin(heading) * length) / steps;
    heading += turn / steps / 2;
  }
}
const arc = (radius: number, turn: number) => go(radius * Math.abs(turn), turn);
go(18);
arc(3, -Math.PI);
go(14);
arc(4.5, 2 * Math.PI);
arc(4.5, -2 * Math.PI);
go(14);
arc(3, -Math.PI);
go(10);
// The boat stops where the course begins.
const stop = 0;

export class Pilot {
  x = -4;
  z = 8;
  heading = 0;
  speed = 0;
  private bend = 0;
  private aim = 0;
  private resting = REST_S;

  move(top: number, dt: number) {
    if (!dt) return;
    let ahead = 0;
    for (let i = 0; i < course.length; i++) {
      const [tx, tz] = course[this.aim] ?? [0, 0];
      ahead = Math.hypot(tx - this.x, tz - this.z);
      // Wait at the stop: the point ahead stays there until the boat has rested.
      if (ahead > LEAD || (this.aim === stop && this.resting < REST_S)) break;
      if (this.aim === stop) this.resting = 0;
      this.aim = (this.aim + 1) % course.length;
    }
    const waiting = this.aim === stop && this.resting < REST_S;
    if (waiting && this.speed < 0.1) this.resting += dt;
    // Metres left to where the boat comes to rest, a little before the point it steers for.
    const left = ((stop - this.aim + course.length) % course.length) * STEP + ahead - 1;
    const wanted = waiting || left < 30 ? Math.sqrt(2 * BRAKE * Math.max(0, left)) : top;
    const change = Math.min(top, wanted) - this.speed;
    this.speed = Math.max(
      0,
      this.speed + Math.max(-1.3 * BRAKE * dt, Math.min(SPEED_UP * dt, change)),
    );
    const [tx, tz] = course[this.aim] ?? [0, 0];
    const off = Math.atan2(tz - this.z, tx - this.x) - this.heading;
    const wantedBend = (2 * Math.sin(off)) / Math.max(ahead, 1);
    this.bend += (wantedBend - this.bend) * (1 - Math.exp((-dt * Math.max(this.speed, 1)) / 0.8));
    this.heading += this.bend * this.speed * dt;
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.z += Math.sin(this.heading) * this.speed * dt;
  }
}
