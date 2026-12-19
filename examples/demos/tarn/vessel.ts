import type { Water, WaterPoint } from "cozywater";
import * as T from "three";

// One wiring for everything that floats in Tarn to Tide: the rafts, the
// duck and the drifting log meet the water the same way, only their size
// and mass differ. Whatever moves a vessel (film route, free paddling,
// the current) only hands `place` its position and heading each frame.
//
// - Buoyancy: nine probes over the hull read the same surface the water
//   draws (swell plus the interactive ripples). A damped spring by mass
//   gives heave, pitch and roll some lag, so passing waves climb the hull.
// - Bow ripples: two discs at the bow push the ripple patch in proportion
//   to the speed through the water. A vessel at rest, or one carried by
//   the current, disturbs nothing.
// - Wake and contact foam: a box wake source driven by the same motion.
//   No heave input, so bobbing alone never emits rings.

type Surface = Pick<Water, "sample" | "heightAt" | "addWakeSource">;
type Patch = Pick<Water, "enableInteractive" | "disableInteractive" | "addDisturber">;

export interface Hull {
  halfWidth: number;
  halfLength: number;
  /** Local Z sign of the bow: -1 for the rafts and log, +1 for the duck. */
  bow?: 1 | -1;
  /** Model origin below the mean waterline in metres. */
  draft?: number;
  /** Natural heave period in seconds. A heavier hull answers slower. */
  period?: number;
  /** Fraction of critical damping. */
  damping?: number;
  /** Wake source strength. Defaults to the raft's 0.14, scaled by width. */
  wake?: number;
  /** Bow discs in the ripple patch. Off for passive drifters. */
  ripples?: boolean;
}

// The Dawn Tarn raft is the reference: 1.54 m beam, 2.1 m long.
const RAFT_BEAM = 0.77;
const FULL_SPEED = 2.65;

export interface Vessel {
  /** Move the hull to (x, z) facing `yaw` (three.js rotation.y). */
  place(x: number, z: number, yaw: number, dt?: number): void;
  /** Register the bow discs with the current ripple patch. */
  attach(water: Patch): void;
  /** Speed through the water in m/s. */
  readonly speed: number;
}

const fleet = new WeakMap<T.Object3D, Vessel>();
/** The vessel wiring of a model placed with `vessel`. */
export function vesselOf(model: T.Object3D) {
  const found = fleet.get(model);
  if (!found) throw Error(`${model.name || "Model"} has no vessel`);
  return found;
}

export function vessel(scene: T.Scene, water: Surface, model: T.Object3D, hull: Hull): Vessel {
  const {
    halfWidth: hw,
    halfLength: hl,
    bow = -1,
    draft = 0,
    period = 1.3,
    damping = 0.45,
    ripples = true,
  } = hull;
  const size = T.MathUtils.clamp(hw / RAFT_BEAM, 0.3, 1.5);
  const wake = hull.wake ?? 0.14 * size;
  if (!model.parent) scene.add(model);
  const omega = (2 * Math.PI) / period;
  // Heave, pitch and roll with their rates.
  const state = { y: 0, vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 };
  let started = false,
    last = 0,
    yaw = 0,
    vx = 0,
    vz = 0,
    speed = 0,
    travel = 0;
  const at = { x: 0, z: 0 };
  function height(x: number, z: number) {
    const h = water.heightAt(x, z);
    return Number.isFinite(h) ? h : last;
  }
  function spring(target: number, value: number, rate: number, dt: number) {
    const accel = omega * omega * (target - value) - 2 * damping * omega * rate;
    return rate + accel * dt;
  }
  function place(x: number, z: number, heading: number, dt = 1 / 60) {
    const jump = !started || Math.hypot(x - at.x, z - at.z) > Math.max(2, 12 * dt);
    if (dt > 0 && !jump) {
      vx = (x - at.x) / dt;
      vz = (z - at.z) / dt;
    } else vx = vz = 0;
    at.x = x;
    at.z = z;
    yaw = heading;
    const { flowX, flowZ } = water.sample(x, z);
    const through = jump ? 0 : Math.hypot(vx - flowX, vz - flowZ);
    speed = dt > 0 ? T.MathUtils.damp(speed, through, 8, dt) : speed;
    travel += speed * dt;
    // Least-squares plane through a 3 x 3 probe grid in hull space.
    const c = Math.cos(heading),
      s = Math.sin(heading);
    let sum = 0,
      along = 0,
      across = 0;
    for (const u of [-1, 0, 1])
      for (const v of [-1, 0, 1]) {
        const lx = u * hw * 0.85,
          lz = v * hl * 0.85;
        const h = height(x + lx * c + lz * s, z - lx * s + lz * c);
        sum += h;
        across += h * u;
        along += h * v;
      }
    const mean = sum / 9;
    last = mean;
    // Slopes per metre: sum(h * u) / sum(u^2) over the grid, u in metres.
    const rollTarget = Math.atan(across / (6 * hw * 0.85));
    const pitchTarget = Math.atan(along / (6 * hl * 0.85));
    if (jump || dt <= 0) {
      Object.assign(state, { y: mean, vy: 0, pitch: pitchTarget, vp: 0, roll: rollTarget, vr: 0 });
    } else {
      // Semi-implicit Euler stays stable at 1/60 s for periods above 0.2 s.
      state.vy = spring(mean, state.y, state.vy, dt);
      state.y += state.vy * dt;
      state.vp = spring(pitchTarget, state.pitch, state.vp, dt);
      state.pitch += state.vp * dt;
      state.vr = spring(rollTarget, state.roll, state.vr, dt);
      state.roll += state.vr * dt;
    }
    started = true;
    model.position.set(x, state.y - draft, z);
    // three.js YXZ: a positive x rotation lowers local +Z, a positive z
    // rotation lifts local +X.
    model.rotation.set(-state.pitch, heading, state.roll, "YXZ");
  }
  water.addWakeSource({
    pose: () => (started ? { x: at.x, z: at.z, yaw, vx, vz } : undefined),
    footprint: "box",
    radius: hw,
    halfLength: hl,
    reserved: true,
    strength: wake,
  });
  function attach(patch: Patch) {
    if (!ripples) return;
    for (const side of [-1, 1]) {
      const lx = side * hw * 0.78,
        lz = bow * hl * 0.83;
      const point = { x: 0, z: 0 };
      patch.addDisturber({
        position: () => {
          const c = Math.cos(yaw),
            s = Math.sin(yaw);
          point.x = at.x + lx * c + lz * s;
          point.z = at.z - lx * s + lz * c;
          return point;
        },
        radius: Math.max(0.1, 0.3 * hw),
        // Two bow corners meet the water separately. Pulsing by distance
        // travelled breaks the front into small leading crests.
        get strength() {
          const pressure = T.MathUtils.smoothstep(speed, 0.15, FULL_SPEED);
          const phase = travel * 3.7 + side * 1.3 + Math.sin(travel * 2.3 + side);
          return pressure * size * (0.009 + 0.025 * Math.max(0, Math.sin(phase)));
        },
      });
    }
  }
  const self: Vessel = {
    place,
    attach,
    get speed() {
      return speed;
    },
  };
  fleet.set(model, self);
  return self;
}

/** The ripple patch rides with `follow` and carries every vessel's bow
 * discs. Wires the page's `#ripples` toggle when there is one. */
export function ripplePatch(water: Patch, follow: () => WaterPoint, vessels: Vessel[]) {
  function enable() {
    if (!water.enableInteractive({ size: 30, resolution: 512, follow, buoyancy: true })) return;
    for (const v of vessels) v.attach(water);
  }
  enable();
  const toggle = document.querySelector<HTMLButtonElement>("#ripples");
  if (toggle)
    toggle.onclick = () => {
      const on = toggle.getAttribute("aria-pressed") !== "true";
      if (on) enable();
      else water.disableInteractive();
      toggle.textContent = on ? "Ripples on" : "Ripples off";
      toggle.setAttribute("aria-pressed", String(on));
      toggle.blur();
    };
}
