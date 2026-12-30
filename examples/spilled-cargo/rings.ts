import type { Water } from "cozywater";

export interface Body {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Only this many sources can make wakes at once (docs/concepts.md). */
const SLOTS = 8;
const FADE_S = 0.8;
/** A body that has a slot counts as this much nearer, so two bodies do not swap back and forth. */
const KEEP = 0.8;

/**
 * Soft rings round the bodies nearest to a point. The water knows a fixed set of eight wake
 * sources, however many bodies float on it. A source is lent to a body, fades out when others
 * come nearer, and moves on once nothing of it is left to see.
 */
export class Rings {
  private readonly slots = Array.from({ length: SLOTS }, () => ({
    body: undefined as Body | undefined,
    level: 0,
  }));
  constructor(
    water: Pick<Water, "addWakeSource">,
    { radius, strength }: { radius: number; strength: number },
  ) {
    for (const slot of this.slots)
      water.addWakeSource({
        footprint: "box",
        radius,
        pose: () => slot.body && { ...slot.body, strength: strength * slot.level },
      });
  }
  update(bodies: readonly Body[], x: number, z: number, dt: number) {
    const held = new Set(this.slots.map((slot) => slot.body));
    const near = bodies
      .map((body) => ({
        body,
        distance: Math.hypot(body.x - x, body.z - z) * (held.has(body) ? KEEP : 1),
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, SLOTS)
      .map(({ body }) => body);
    const waiting = near.filter((body) => !held.has(body));
    for (const slot of this.slots) {
      if (!slot.body) {
        slot.body = waiting.shift();
        continue;
      }
      const goal = near.includes(slot.body) ? 1 : 0;
      const step = dt / FADE_S;
      slot.level += Math.max(-step, Math.min(step, goal - slot.level));
      // One update without a body lets the water forget where this source was.
      if (slot.level === 0) slot.body = undefined;
    }
  }
}
