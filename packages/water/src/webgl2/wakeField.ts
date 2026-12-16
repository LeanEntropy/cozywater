// Shared top-down wake field for moving objects.
//
// A small top-down render target (default 64 m x 64 m at 256 px, 0.25 m per texel) that
// follows a focus point (the raft, later the player). Each frame one full-target pass
// evaluates every source (hull rings, Kelvin arms, a trail) and writes
//   RG = surface slope, B = wake intensity (day: a faint lift; night: the sea-glow mask).
// The water reads it with ONE fetch per pixel, so the per-pixel cost no longer grows with
// the number of sources.
//
// the raft's wake is laid along the PATH it sailed (MAX_TRAIL samples of the first
// reserved source, uploaded as uTrail): a stern wash and two bow arms that age, widen and dissolve
// where they were left, so the wake bends with a turn and never swings behind the heading or stops
// on the window's edge. Still one pass, still one fetch in the water; the source budget is unchanged.
//
// Budget: MAX_FIELD_SOURCES = 8 per field, the
// first 2 for reserved sources (the raft, the swimmer). Past 8, rankWakeSources() culls what
// is outside the window and keeps the best by strength / distance; an evicted source fades
// out over WAKE_FADE_S before a newcomer fades in, so nothing pops. More than 8 visible at
// once: add a second field (another focus), never a bigger loop.

import * as THREE from "three";

export const MAX_FIELD_SOURCES = 8;

export interface WakeSource {
  x: number;
  z: number;
  /** 0..1 */
  strength: number;
  /** m/s */
  speed: number;
  /** unit heading */
  dirX: number;
  dirZ: number;
  halfLength: number;
  halfWidth: number;
  /** stable id: needed for the fade in/out across frames (no id: no fade) */
  id?: string;
  /** the raft and the swimmer: always get one of the RESERVED_WAKE_SLOTS */
  reserved?: boolean;
  footprint?: "circle" | "box" | "texture";
}

/** slots kept for the raft and the swimmer, whatever else is on the water */
export const RESERVED_WAKE_SLOTS = 2;
/** an admitted source fades in, an evicted one fades out, over this time (no pop) */
export const WAKE_FADE_S = 0.25;

export interface WakeRank {
  /** the sources that get a slot, best first (reserved first) */
  kept: WakeSource[];
  /** in the field window but over the budget */
  dropped: number;
  /** outside the field window (they would draw nothing) or strength 0 */
  culled: number;
}

const wakeScore = (s: WakeSource, fx: number, fz: number): number =>
  s.strength / (1 + (Math.hypot(s.x - fx, s.z - fz) / 16) ** 2);

/** The budget rule: cull what cannot show in the window,
 * give the first RESERVED_WAKE_SLOTS reserved sources their slots, then fill the rest by
 * score = strength / (1 + (distance to the focus / 16 m)^2). Ties: id, then input order.
 * Deterministic and independent of the input order (for sources with ids). */
export function rankWakeSources(
  sources: readonly WakeSource[],
  focusX: number,
  focusZ: number,
  fieldSize: number,
  max = MAX_FIELD_SOURCES,
): WakeRank {
  const half = fieldSize / 2;
  let culled = 0;
  const cand: { s: WakeSource; score: number; i: number; res: number }[] = [];
  sources.forEach((s, i) => {
    // rings reach ~8 m past the hull, a moving body's trail ~12 m more per m/s (capped)
    const reach = Math.max(s.halfLength, s.halfWidth) + 8 + 12 * Math.min(Math.max(s.speed, 0), 2);
    if (
      s.strength <= 0 ||
      Math.abs(s.x - focusX) > half + reach ||
      Math.abs(s.z - focusZ) > half + reach
    ) {
      culled++;
      return;
    }
    cand.push({ s, score: wakeScore(s, focusX, focusZ), i, res: 1 });
  });
  const byScore = (
    a: { s: WakeSource; score: number; i: number },
    b: { s: WakeSource; score: number; i: number },
  ): number => b.score - a.score || (a.s.id ?? "").localeCompare(b.s.id ?? "") || a.i - b.i;
  const reserved = cand.filter((c) => c.s.reserved).sort(byScore);
  for (const c of reserved.slice(0, RESERVED_WAKE_SLOTS)) c.res = 0;
  cand.sort((a, b) => a.res - b.res || byScore(a, b));
  const kept = cand.slice(0, max).map((c) => c.s);
  return { kept, dropped: cand.length - kept.length, culled };
}

const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** samples of the trail owner's path (the raft): newest first, the live position at 0. */
export const MAX_TRAIL = 20;
/** a trail sample older than this is dropped (s) */
export const TRAIL_LIFE_S = 9;

const fragment = /* glsl */ `
#define N_SRC ${MAX_FIELD_SOURCES}
#define N_TRAIL ${MAX_TRAIL}
uniform vec3 uRect;           // centre x, centre z, size (m)
uniform float uTime;
uniform sampler2D footprint;
uniform float shape[N_SRC];
uniform vec3 splash;
uniform vec4 hullPose; // cos, sin, turn rate, map width
uniform int uCount;
uniform vec4 uSrc[N_SRC];     // x, z, strength 0..1, speed m/s
uniform vec4 uSrcDir[N_SRC];  // dir.x, dir.z, half length, half width
uniform vec4 uTrail[N_TRAIL]; // x, z, age (s), speed (m/s): the trail owner's path, newest first
uniform vec4 uBounds;
uniform int uTrailN;          // samples in use (0: no trail)
uniform vec4 uTrailHull;      // half length, half width, strength, owner slot
varying vec2 vUv;

// WATER-02: the wake of the trail owner, laid along the PATH it sailed (not a rigid tail behind its
// heading): the stern wash (a foam lane that widens and dissolves with age) and the two bow arms
// (a short wave packet moving out at a fixed share of the speed: a V of ~19 degrees that bends with
// the turns). Everything fades with the age of the water it was laid on, so it never ends on an edge.
vec3 trailWake(vec2 xz) {
  if (uTrailN < 2 || any(lessThan(xz,uBounds.xy)) || any(greaterThan(xz,uBounds.zw))) return vec3(0.0);
  float best = 1e9;
  vec2 bd = vec2(0.0);
  float bAge = 0.0;
  float bSpd = 0.0;
  float bI = 0.0;
  for (int i = 0; i < N_TRAIL - 1; i++) {
    if (i >= uTrailN - 1) break;
    vec4 a = uTrail[i];
    vec4 b = uTrail[i + 1];
    vec2 ab = b.xy - a.xy;
    float h = clamp(dot(xz - a.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    vec2 d = xz - (a.xy + ab * h);
    float dd = dot(d, d);
    if (dd < best) {
      best = dd;
      bd = d;
      bAge = mix(a.z, b.z, h);
      bSpd = mix(a.w, b.w, h);
      bI = float(i) + h;
    }
  }
  float hl = uTrailHull.x;
  float hw = uTrailHull.y;
  float L = sqrt(best);
  vec2 nl = bd / max(L, 1e-3);
  float v = clamp(bSpd, 0.4, 12.0);
  float spK = smoothstep(0.25, 3.0, bSpd);
  float tStern = bAge - hl / v;   // time since the stern left this water
  float tBow = bAge + hl / v;     // time since the bow reached it
  // nothing ahead of the bow (the head of the path is the hull's centre)
  vec4 s0 = uSrc[int(uTrailHull.w)];
  vec2 dir0 = uSrcDir[int(uTrailHull.w)].xy;
  float ahead = dot(xz - s0.xy, dir0) - hl;
  float mask = mix(1.0, 1.0 - smoothstep(-1.0, 0.6, ahead), 1.0 - smoothstep(1.0, 2.5, bI));
  // the old end of the path: fade out, never a cut
  float tailK = 1.0 - smoothstep(float(uTrailN) - 3.0, float(uTrailN) - 1.2, bI);
  vec3 acc = vec3(0.0);
  // --- stern wash
  float tf = min(2.6, 12.0 / v);
  float w = hw * 0.8 + 0.22 * max(tStern, 0.0);
  float wash = exp(-L * L / (w * w * 0.55)) + 0.45 * exp(-(L - w) * (L - w) / 0.2);
  float washK = smoothstep(0.0, 0.3, tStern) * exp(-max(tStern, 0.0) / tf) * spK;
  acc.z += wash * washK * 0.52;
  // the wash is churned: a little slope so it breaks the reflection (the surface adds the foam)
  acc.xy += nl * sin(L * 4.0 - bAge * 3.0) * wash * washK * 0.05;
  // --- bow arms
  float ta = min(3.0, 18.0 / v);
  float c = 0.33 * v;
  float x = L - (hw * 0.9 + c * tBow);
  float sig = 0.55 + 0.1 * tBow;
  float env = exp(-x * x / (sig * sig)) * exp(-tBow / ta) * smoothstep(0.0, 0.5, tBow) * spK;
  acc.xy += nl * (-sin(x * 3.6)) * env * 0.3;
  acc.z += exp(-x * x / (0.5 + 0.3 * tBow)) * exp(-tBow / 1.6) * smoothstep(0.1, 0.5, tBow) * spK * 0.6;
  return acc * mask * tailK * uTrailHull.z;
}

void main() {
  vec2 xz = uRect.xy + (vUv - 0.5) * uRect.z;
  float t = uTime;
  vec3 acc = vec3(0.0);
  if (splash.z > 0.) {
    vec2 d = xz - splash.xy;
    float r = length(d) - .22 - 1.55 * (1. - splash.z);
    float crest = exp(-32. * r*r) * splash.z;
    acc = vec3(normalize(d + 1e-4) * crest * .28, crest * 1.4);
  }
  for (int i = 0; i < N_SRC; i++) {
    if (i >= uCount) break;
    vec4 s = uSrc[i];
    if (s.z <= 0.0) continue;
    vec4 sd = uSrcDir[i];
    vec2 dir = sd.xy;
    vec2 perp = vec2(-dir.y, dir.x);
    vec2 d = xz - s.xy;
    float along = dot(d, dir);
    float lat = dot(d, perp);
    // rounded hull footprint (corner radius 1.2 m): rings and foam never look boxy
    vec2 q = abs(vec2(along, lat)) - (sd.zw - 1.2);
    float r = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 1.2;
    float spd = s.w;
    bool raft = shape[i] > 0.5;
    // Human-scale contacts need a small radius and tighter rings than a hull.
    bool legs = shape[i] < -.5 && sd.w < .25;
 if(shape[i]<-.5)r=length(d)-sd.w;
 else if(!raft){
 vec2 box=abs(vec2(along,lat))-sd.zw;
 r=length(max(box,0.))+min(max(box.x,box.y),0.);
 }
    if (legs) {
      r = length(d) - sd.w;
      if (r > 4.) continue;
    }
    vec2 relative = dir * spd;
    if (raft) {
      vec2 local = mat2(hullPose.x,hullPose.y,-hullPose.y,hullPose.x)*d;
      r = texture2D(footprint, .5 + local/hullPose.w).r * 10. - 1.;
      if (r > 8.9) continue;
      relative += hullPose.z * vec2(d.y,-d.x);
    }
    float still = 1.0 - smoothstep(0.4, 2.5, spd);
    // soft lapping rings round a hull at rest (they give way to the wake once it moves)
    float ringEnv = exp(-max(r, 0.0) * 0.6) * step(0.0, r);
    float ring = sin(r * 3.4 - t * 2.2) * ringEnv;
    if (legs) {
      ring = sin(r * 8. - t * 5.) * ringEnv * exp(-max(0.,r)) * 2.5;
      acc.z += max(0.,ring) * s.z * .52;
    }
    acc.xy += normalize(d + 1e-4) * ring * (0.02 + 0.035 * still) * s.z;
    // the contact line: a thin collar of foam, heavier at the bow of a moving hull
    float bow = 0.5 + 0.5 * clamp(along / max(sd.z, 0.5), -1.0, 1.0);
    if (raft) {
      float leading = dot(relative, normalize(d + 1e-4));
      float sweep = length(relative - dir*spd);
      bow = smoothstep(-.25,1.8,leading);
      acc.xy += normalize(d + 1e-4)*ring*.09*min(sweep,1.);
      spd = length(relative);
      float exposed=mix(smoothstep(-.15,.6,dot(normalize(d+1e-4),vec2(.6,.8))),bow,smoothstep(.1,.7,spd));
      acc.z+=exposed*(1.-smoothstep(.04,.3,abs(r)))*(.56+.09*sin(t*1.96))*s.z;
    }
    acc.z += exp(-abs(r) * 1.9) * (0.22 + 0.5 * smoothstep(0.3, 3.0, spd) * bow) * s.z;
    // a body with no path trail (a rock in the current): a short V and a foam streak downstream
    bool trailOwner = uTrailN >= 2 && i == int(uTrailHull.w);
    float behind = -along - sd.z;
    if (!raft && !trailOwner && spd > 0.05 && behind > 0.0) {
      float fadeIn = smoothstep(0.0, 1.5, behind);
      float len = legs ? 1.1 : 3.0 + 5.0 * min(spd, 2.0);
      float arm = abs(lat) - sd.w * 0.6 - behind * 0.34;
      float armW = exp(-arm * arm / (0.2 + behind * 0.05)) * exp(-behind / len);
      acc.xy += perp * sign(lat) * armW * fadeIn * sin(behind * 2.6 - t * 4.0) * 0.07 * min(spd, 2.0) * s.z;
      float streak = exp(-lat * lat / (sd.w * sd.w * 0.35 + behind * 0.25)) * exp(-behind / (len * 0.7)) * fadeIn;
      acc.z += (armW * 0.3 + streak * 0.5) * min(spd, 1.5) * s.z;
    }
  }
  acc += trailWake(xz);
  // fade to zero at the field border (no seam where the water stops reading it)
  vec2 e = min(vUv, 1.0 - vUv);
  acc *= smoothstep(0.0, 0.1, min(e.x, e.y));
  gl_FragColor = vec4(acc, 1.0);
}
`;

export class WakeField {
  readonly target: THREE.WebGLRenderTarget;
  /** centre x, centre z, size (m), on (1/0): the water's uWakeRect */
  readonly rect = new THREE.Vector4(0, 0, 64, 0);
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;

  readonly splash = new THREE.Vector3();
  readonly pose = new THREE.Vector4();
  private readonly limit: number;
  constructor(footprint: THREE.Texture, sizeM = 64, res = 256, maxSources = MAX_FIELD_SOURCES) {
    if (!Number.isInteger(maxSources) || maxSources < 1 || maxSources > MAX_FIELD_SOURCES)
      throw Error("Expected 1 to 8 wake sources");
    this.limit = maxSources;
    this.rect.z = sizeM;
    this.target = new THREE.WebGLRenderTarget(res, res, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.target.texture.name = "wake-field";
    const src: THREE.Vector4[] = [];
    const dir: THREE.Vector4[] = [];
    for (let i = 0; i < MAX_TRAIL; i++) this.trailU.push(new THREE.Vector4());
    for (let i = 0; i < MAX_FIELD_SOURCES; i++) {
      src.push(new THREE.Vector4());
      dir.push(new THREE.Vector4(1, 0, 1, 1));
    }
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        footprint: { value: footprint },
        shape: { value: new Float32Array(MAX_FIELD_SOURCES) },
        splash: { value: this.splash },
        hullPose: { value: this.pose },
        uRect: { value: new THREE.Vector3(0, 0, sizeM) },
        uTime: { value: 0 },
        uCount: { value: 0 },
        uSrc: { value: src },
        uSrcDir: { value: dir },
        uTrail: { value: this.trailU },
        uBounds: { value: new THREE.Vector4() },
        uTrailN: { value: 0 },
        uTrailHull: { value: new THREE.Vector4(3, 3, 0, 0) },
      },
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  private readonly weights = new Map<string, number>();
  // the trail owner's path (the first reserved source with an id: the raft). Stored
  // samples are [x, z, clock at the time, speed]; the live position is prepended on upload.
  private readonly trailU: THREE.Vector4[] = [];
  private trail: { x: number; z: number; t: number; speed: number }[] = [];
  private trailId: string | null = null;
  private clock = 0;
  /** samples uploaded by the last setSources() (debug, tests, telemetry) */
  trailCount = 0;

  /** Forget the path (a teleport): the wake starts again from the hull. */
  advect(x: number, z: number) {
    for (const p of this.trail) {
      p.x += x;
      p.z += z;
    }
  }
  clearTrail(): void {
    this.trail = [];
  }

  private stepTrail(slots: { s: WakeSource; w: number }[], dt: number): void {
    this.clock += dt;
    const now = this.clock;
    const slot = slots.findIndex((e) => e.s.reserved && e.s.id);
    const hull = this.mat.uniforms.uTrailHull?.value as THREE.Vector4;
    const nU = this.mat.uniforms.uTrailN as { value: number };
    const own = slot >= 0 ? slots[slot] : undefined;
    if (!own) {
      this.trail = [];
      this.trailId = null;
      nU.value = 0;
      this.trailCount = 0;
      return;
    }
    const s = own.s;
    if (this.trailId !== s.id) {
      this.trail = [];
      this.trailId = s.id as string;
    }
    const last = this.trail[0];
    const moved = last ? Math.hypot(s.x - last.x, s.z - last.z) : Number.POSITIVE_INFINITY;
    // a jump (teleport, bookmark): no streak across the lake
    if (last && moved > 12 + Math.abs(s.speed) * 0.5) this.trail = [];
    const spacing = Math.max(1, Math.min(Math.abs(s.speed) * TRAIL_LIFE_S, 54) / (MAX_TRAIL - 3));
    if (this.trail.length === 0 || moved >= spacing)
      this.trail.unshift({ x: s.x, z: s.z, t: now, speed: Math.abs(s.speed) });
    while (
      this.trail.length > MAX_TRAIL - 1 ||
      (this.trail.length > 0 && now - (this.trail.at(-1)?.t ?? now) > TRAIL_LIFE_S)
    )
      this.trail.pop();
    // upload: the live hull first, then the stored samples
    this.trailU[0]?.set(s.x, s.z, 0, Math.abs(s.speed));
    let minX = s.x,
      maxX = s.x,
      minZ = s.z,
      maxZ = s.z,
      fastest = Math.abs(s.speed),
      oldest = 0;
    let n = 1;
    for (const p of this.trail) {
      // (skip a stored sample the hull is still sitting on: a zero-length first segment)
      if (n === 1 && Math.hypot(p.x - s.x, p.z - s.z) < 0.05) continue;
      this.trailU[n]?.set(p.x, p.z, now - p.t, p.speed);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
      fastest = Math.max(fastest, p.speed);
      oldest = now - p.t;
      n++;
    }
    // Conservative envelope for the entire polyline, including turns.
    // Allow four Gaussian widths beyond both the bow packet and stern wash.
    const bow = 0.9 * s.halfWidth + 0.33 * (Math.max(0.4, fastest) * oldest + s.halfLength);
    const sigma = 0.55 + 0.1 * (oldest + s.halfLength / 0.4);
    const wash = 0.8 * s.halfWidth + 0.22 * oldest;
    const pad = Math.max(bow + 4 * sigma, 4 * wash);
    (this.mat.uniforms.uBounds as { value: THREE.Vector4 }).value.set(
      minX - pad,
      minZ - pad,
      maxX + pad,
      maxZ + pad,
    );
    nU.value = n;
    this.trailCount = n;
    hull.set(s.halfLength, s.halfWidth, s.strength * own.w, slot);
  }
  /** what the last setSources() put in the slots (debug, tests, telemetry) */
  drawn: { id: string | undefined; strength: number }[] = [];
  lastRank: WakeRank = { kept: [], dropped: 0, culled: 0 };

  /** Rank the sources (rankWakeSources) and upload them. `dt` (s) drives the fades; the
   * default Infinity applies the ranking at once. The focus defaults to the field centre of
   * the last render(). Slot order: kept sources already drawn (and reserved ones), then
   * evicted ones still fading out, then newcomers, which fade in once a slot is free. */
  setSources(
    sources: readonly WakeSource[],
    dt = Number.POSITIVE_INFINITY,
    focusX = this.rect.x,
    focusZ = this.rect.y,
  ): void {
    const rank = rankWakeSources(sources, focusX, focusZ, this.rect.z, this.limit);
    this.lastRank = rank;
    const step = Number.isFinite(dt) ? Math.max(0, dt) / WAKE_FADE_S : Number.POSITIVE_INFINITY;
    const keptIds = new Set<string>();
    for (const s of rank.kept) if (s.id) keptIds.add(s.id);
    const byId = new Map<string, WakeSource>();
    for (const s of sources) if (s.id) byId.set(s.id, s);
    const slots: { s: WakeSource; w: number }[] = [];
    const fresh: WakeSource[] = [];
    for (const s of rank.kept) {
      if (!s.id) {
        slots.push({ s, w: 1 });
        continue;
      }
      const w0 = this.weights.get(s.id);
      if (w0 === undefined && !s.reserved && Number.isFinite(step)) {
        fresh.push(s);
        continue;
      }
      const w = Math.min(1, (w0 ?? 0) + step);
      this.weights.set(s.id, w);
      slots.push({ s, w });
    }
    for (const [id, w0] of this.weights) {
      if (keptIds.has(id)) continue;
      const s = byId.get(id);
      const w = w0 - step;
      if (!s || w <= 0 || slots.length >= this.limit) {
        this.weights.delete(id);
        continue;
      }
      this.weights.set(id, w);
      slots.push({ s, w });
    }
    for (const s of fresh) {
      if (slots.length >= this.limit) break;
      const w = Math.min(1, step);
      this.weights.set(s.id as string, w);
      slots.push({ s, w });
    }
    (this.mat.uniforms.uCount as { value: number }).value = slots.length;
    const src = this.mat.uniforms.uSrc?.value as THREE.Vector4[];
    const dir = this.mat.uniforms.uSrcDir?.value as THREE.Vector4[];
    for (let i = 0; i < MAX_FIELD_SOURCES; i++) {
      const e = slots[i];
      if (!e) {
        src[i]?.set(0, 0, 0, 0);
        continue;
      }
      const shape = this.mat.uniforms.shape?.value as Float32Array;
      shape[i] = e.s.footprint === "texture" ? 1 : e.s.footprint === "circle" ? -1 : 0;
      src[i]?.set(e.s.x, e.s.z, e.s.strength * e.w, e.s.speed);
      dir[i]?.set(e.s.dirX, e.s.dirZ, e.s.halfLength, e.s.halfWidth);
    }
    this.drawn = slots.map((e) => ({ id: e.s.id, strength: e.s.strength * e.w }));
    this.stepTrail(slots, Number.isFinite(dt) ? Math.max(0, dt) : 0);
  }

  /** Re-centre on `focusX/Z` (snapped to whole texels, so the pattern never swims) and render. */
  render(renderer: THREE.WebGLRenderer, focusX: number, focusZ: number, time: number): void {
    const texel = this.rect.z / this.target.width;
    this.rect.x = Math.round(focusX / texel) * texel;
    this.rect.y = Math.round(focusZ / texel) * texel;
    this.rect.w = 1;
    (this.mat.uniforms.uRect as { value: THREE.Vector3 }).value.set(
      this.rect.x,
      this.rect.y,
      this.rect.z,
    );
    (this.mat.uniforms.uTime as { value: number }).value = time;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prev);
  }

  setFootprint(texture: THREE.Texture) {
    const u = this.mat.uniforms.footprint;
    if (u) u.value = texture;
  }
  dispose(): void {
    for (const o of this.scene.children) if (o instanceof THREE.Mesh) o.geometry.dispose();
    this.target.dispose();
    this.mat.dispose();
  }
}
