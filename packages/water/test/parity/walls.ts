import * as T from "three";
import { lapSea } from "../../src/core/lapping";
import { makeWall } from "../../src/core/outline";
import { wallHeight, wallUniforms, wallWaveUniforms } from "../../src/core/walls";
import { WALLS_GLSL } from "../../src/shaders/walls.glsl";

const CYCLE = 0.18; // rings per second

/** A hexagon, a long turned box, a bay, a pair of close posts and two circles, as both twins get them. */
export const parityWalls = [
  { outline: Array.from({ length: 6 }, (_, i): [number, number] => [
      3 * Math.cos((i * Math.PI) / 3),
      3 * Math.sin((i * Math.PI) / 3),
    ]), x: -8, z: -8 },
  { halfWidth: 0.8, halfLength: 4, x: 8, z: -7, yaw: 0.7, reflect: 1 },
  { outline: [[0, 0], [5, 0], [5, 2], [2, 2], [2, 5], [0, 5]] as [number, number][], x: -9, z: 5, reflect: 0.8 },
  { halfWidth: 0.3, halfLength: 0.3, x: 7, z: 8, reflect: 0.7 },
  { halfWidth: 0.3, halfLength: 0.3, x: 8.3, z: 8 },
  { x: 1.5, z: 1, radius: 0.19, reflect: 0.5 },
  { x: 1, z: 11, radius: 0.9, reflect: 1 },
].map((input) => makeWall(input));
export const parityCases = [
  { name: "calm lapping", amp: 0, swell: 0, sea: 0.03, times: [1.1, 7.7] },
  { name: "lapping", amp: 0, swell: 0, sea: 0.3, times: [0.3, 1.1, 7.7] },
  { name: "return", amp: 0.2, swell: 0.1, sea: 0.3, times: [0.3, 7.7] },
];
export const WALL_SPAN = 32;
export const cyclesAt = (t: number) => t * CYCLE;
/** Lets waves of a size reach the walls. */
export function meetWalls(size: number) {
  for (const wall of parityWalls)
    wall.sea = lapSea(wall.radius, wall.reflect, !wall.points.length, size, wall.life);
}

const inside = (points: readonly (readonly [number, number])[], x: number, z: number) =>
  points.reduce((odd, [ax, az], i) => {
    const [bx, bz] = points[(i + 1) % points.length] as readonly [number, number];
    return az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az) ? !odd : odd;
  }, false);

/** Largest differences of height and slope between the shader and the height query. */
export function wallErrors(pixels: Float32Array, n: number, t: number, amp: number, swell: number) {
  const h = (x: number, z: number) =>
    wallHeight(parityWalls, x, z, 5, t, { amp, dirDeg: 30 }, swell, cyclesAt(t));
  let height = 0;
  let slope = 0;
  let peak = 0;
  for (let i = 0; i < n * n; i++) {
    const x = (((i % n) + 0.5) / n - 0.5) * WALL_SPAN;
    const z = ((Math.floor(i / n) + 0.5) / n - 0.5) * WALL_SPAN;
    // The surface inside a wall is hidden and takes the height of its nearest side, which may tie.
    if (parityWalls.some((wall) => inside(wall.points, x, z))) continue;
    const at = h(x, z);
    peak = Math.max(peak, Math.abs(at));
    const miss = Math.abs((pixels[4 * i] ?? NaN) - at);
    height = Math.max(height, miss);
    const d = 1e-3;
    const [xl, xr, zl, zr] = [h(x - d, z), h(x + d, z), h(x, z - d), h(x, z + d)];
    // Skip creases: the surface turns there, as at a corner of the bay.
    if (Math.abs(xl + xr - 2 * at) > 2e-5 || Math.abs(zl + zr - 2 * at) > 2e-5) continue;
    slope = Math.max(
      slope,
      Math.abs((pixels[4 * i + 1] ?? NaN) - (xr - xl) / (2 * d)),
      Math.abs((pixels[4 * i + 2] ?? NaN) - (zr - zl) / (2 * d)),
    );
  }
  return { height, slope, peak };
}

export function walls() {
  const renderer = new T.WebGLRenderer();
  const n = 128;
  const target = new T.WebGLRenderTarget(n, n, { type: T.FloatType, depthBuffer: false });
  const { spans, edges, ovals } = wallUniforms(parityWalls);
  const material = new T.ShaderMaterial({
    defines: { CW_WALLS: parityWalls.length, CW_WALL_EDGES: edges.length },
    uniforms: {
      uTime: { value: 0 },
      uAmps: { value: new T.Vector2() },
      uWallOn: { value: 1 },
      uWallBeat: { value: 0 },
      uWalls: { value: [] as T.Vector4[] },
      uWallSpan: { value: spans },
      uWallLaps: { value: [] as T.Vector4[] },
      uWallOvals: { value: ovals },
      uWallEdges: { value: edges },
      uWallWaves: { value: [] as T.Vector4[] },
      uWallPhase: { value: [] as T.Vector2[] },
      uWallFlanks: { value: [] as T.Vector4[] },
    },
    vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `
  uniform float uTime;
  uniform vec2 uAmps;
  ${WALLS_GLSL}
  void main(){
   vec2 p=(gl_FragCoord.xy/${n}.-.5)*${WALL_SPAN}.;
   Lap lap; vec3 lapping;
   vec4 back=wallWaves(p,5.,uAmps.x,uAmps.y,0.,lap,lapping);
   gl_FragColor=vec4(back.xyz+lapping,1.);
  }`,
  });
  const geometry = new T.PlaneGeometry(2, 2);
  const plane = new T.Mesh(geometry, material);
  plane.frustumCulled = false;
  const pixels = new Float32Array(n * n * 4);
  const results = [];
  for (const { name, amp, swell, sea, times } of parityCases)
    for (const t of times) {
      meetWalls(sea);
      const { circles, laps, waves, phases, flanks } = wallWaveUniforms(parityWalls, t, 30);
      Object.assign(material.uniforms, {
        uWallBeat: { value: cyclesAt(t) },
        uWalls: { value: circles },
        uWallLaps: { value: laps },
        uWallWaves: { value: waves },
        uWallPhase: { value: phases },
        uWallFlanks: { value: flanks },
      });
      material.uniforms.uTime = { value: t };
      material.uniforms.uAmps = { value: new T.Vector2(amp, swell) };
      material.uniformsNeedUpdate = true;
      renderer.setRenderTarget(target);
      renderer.render(plane, new T.Camera());
      renderer.readRenderTargetPixels(target, 0, 0, n, n, pixels);
      results.push({ name, t, ...wallErrors(pixels, n, t, amp, swell) });
    }
  for (const resource of [geometry, material, target, renderer]) resource.dispose();
  return results;
}
