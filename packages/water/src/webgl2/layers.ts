import * as T from "three";
import { swellUniforms } from "../core/params.js";
import type { WaterQueries } from "../core/queries.js";
import { shoreAt, shoreDistance, shoreField } from "../core/shoreDistance.js";
import type { WaterBody } from "../core/waterAt.js";
import { bakeWaterMap, type MapRect, WaterMapCPU } from "../core/waterMap.js";
import { extendShader } from "./hooks.js";
import type { WaterMaterial } from "./waterMaterial.js";

// One extra draw per distinct body. Its static depth and normalized flow
// are sampled once, while wave gain and speed remain live. Child meshes
// follow the polar grid and stay hidden with it during the mirror pass.
function bakeBody(b: WaterBody, rect: MapRect, density: number) {
  const width = rect.sizeX * density,
    height = rect.sizeZ * density;
  const signed = new Float32Array(width * height);
  let next = 0;
  const map = bakeWaterMap(
    rect,
    width,
    (x, z) => {
      const depth = b.depthAt(x, z);
      signed[next++] = depth;
      const [flowX, flowZ] = depth > 0 ? b.flowAt(x, z) : [0, 0];
      if (![depth, flowX, flowZ].every(Number.isFinite)) throw Error("Invalid body sample");
      return { depth, flowX, flowZ, sun: 1 };
    },
    height,
  );
  const cpu = WaterMapCPU.fromTexture(map, rect, 0);
  const mask = Uint8Array.from(signed, (depth) => Number(depth > 0));
  const field = shoreField(shoreDistance(mask, width, 1 / density, signed), width, density);
  const shore = new T.DataTexture(field, width, height, T.RGBAFormat);
  shore.magFilter = shore.minFilter = T.LinearFilter;
  shore.needsUpdate = true;
  const body: WaterBody = {
    id: b.id,
    level: b.level,
    priority: b.priority,
    depthAt: (x, z) => cpu.sample(x, z).depth,
    flowAt: (x, z) => {
      const p = cpu.sample(x, z);
      return [p.flowX, p.flowZ];
    },
    flowSpeed: () => b.flowSpeed(),
    swellAmp: () => b.swellAmp(),
    ...(b.swellFade ? { swellFade: b.swellFade.bind(b) } : {}),
    ...(b.swellWaves ? { swellWaves: b.swellWaves.bind(b) } : {}),
    ...(b.windWaves ? { windWaves: b.windWaves.bind(b) } : {}),
  };
  return {
    map,
    body,
    shore,
    distance: (x: number, z: number) =>
      shoreAt(field, width, x - rect.x0, z - rect.z0, 1 / density, 4),
  };
}
interface Layer extends ReturnType<typeof bakeBody> {
  mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  handle: { remove(): void };
}

export class BodyLayers {
  private readonly root: T.Mesh<T.BufferGeometry, WaterMaterial>;
  private readonly queries: WaterQueries;
  private readonly layers = new Map<string, Layer>();
  private readonly rect: MapRect;
  private readonly skyOnly = { value: 0 };
  private source: string;
  constructor(mesh: T.Mesh<T.BufferGeometry, WaterMaterial>, queries: WaterQueries, rect: MapRect) {
    this.root = mesh;
    this.queries = queries;
    this.rect = rect;
    this.source = mesh.material.fragmentShader;
  }
  get count() {
    return this.layers.size;
  }
  distance(x: number, z: number) {
    const id = this.queries.sample(x, z).body;
    return (
      (id ? this.layers.get(id)?.distance(x, z) : undefined) ?? this.queries.shoreDistanceAt(x, z)
    );
  }
  reinstall() {
    for (const l of this.layers.values()) l.handle = this.queries.addBody(l.body);
  }
  add(b: WaterBody, density: number) {
    if (!this.queries.ready) throw Error("Await water.ready before adding a body");
    if (!Number.isFinite(b.level)) throw Error("Invalid water level");
    const baked = bakeBody(b, this.rect, density);
    let handle: Layer["handle"];
    try {
      handle = this.queries.addBody(baked.body);
    } catch (e) {
      baked.shore.dispose();
      baked.map.dispose();
      throw e;
    }
    const base = this.root.material;
    if (!this.count) this.source = base.fragmentShader;
    const waves = swellUniforms(b.swellWaves?.());
    const mat = new T.ShaderMaterial({
      vertexShader: base.vertexShader,
      defines: base.defines,
      uniforms: {
        ...base.uniforms,
        uLevel: { value: b.level },
        tMap: { value: baked.map },
        tShore: { value: baked.shore },
        uDefaultDepth: { value: 0 },
        uWaveA: { value: waves.a },
        uWaveB: { value: waves.b },
        uSwellAmp: { value: 0 },
        uSwellFade: { value: new T.Vector2() },
        uWindWaves: { value: new T.Vector4(1, 0, 0, 0) },
        // Walls stand in the base water only, like the height query.
        uWallOn: { value: 0 },
        uFlowSpeed: { value: 0 },
        uFlow: { value: new T.Vector2() },
        uFlowOn: { value: 0 },
        // The carried foam map follows the shore of the base water only.
        foamRect: { value: new T.Vector4(0, 0, 1, 0) },
      },
    });
    const mesh = new T.Mesh(this.root.geometry, mat);
    mesh.renderOrder = this.root.renderOrder;
    this.root.add(mesh);
    const layer = { ...baked, mesh, handle };
    this.layers.set(b.id, layer);
    this.refresh();
    return {
      remove: () => {
        if (this.layers.get(b.id) !== layer) return;
        this.layers.delete(b.id);
        this.release(layer);
        this.refresh();
      },
    };
  }
  // Compare the same bilinear depths on both sides of every overlap.
  // This avoids priority seams caused by blending a precomputed ID mask.
  private refresh() {
    const entries = [
      { priority: 0, material: this.root.material as T.ShaderMaterial },
      ...Array.from(this.layers.values(), (l) => ({
        priority: l.body.priority,
        material: l.mesh.material,
      })),
    ];
    for (const { priority, material } of entries) {
      for (const key of Object.keys(material.uniforms))
        if (key.startsWith("cwAbove")) delete material.uniforms[key];
      let prefix = "",
        tests = "";
      for (const [i, higher] of entries.entries()) {
        const map = higher.material.uniforms.tMap;
        if (higher.priority <= priority || !map) continue;
        const key = `cwAbove${i}`;
        material.uniforms[key] = map;
        prefix += `uniform sampler2D ${key};\n`;
        tests += `if(texture2D(${key},shoreUV).r>0.)discard;\n`;
      }
      material.fragmentShader = tests
        ? prefix +
          extendShader(
            this.source,
            "beforeColor",
            `if(all(greaterThanEqual(shoreUV,vec2(0.)))&&all(lessThanEqual(shoreUV,vec2(1.)))){${tests}}`,
          )
        : this.source;
      material.needsUpdate = true;
    }
  }
  extend(
    hook: Parameters<typeof extendShader>[1],
    code: string,
    uniforms: Record<string, T.IUniform>,
  ) {
    this.source = extendShader(this.source, hook, code);
    Object.assign(this.root.material.uniforms, uniforms);
    for (const l of this.layers.values()) Object.assign(l.mesh.material.uniforms, uniforms);
    this.refresh();
  }
  /** Follow the root after a tier change replaced its grid. */
  setGeometry(geometry: T.BufferGeometry) {
    for (const layer of this.layers.values()) layer.mesh.geometry = geometry;
  }
  setPatch(defines: T.ShaderMaterial["defines"], surface?: Record<string, T.IUniform>) {
    const apply = (mat: T.ShaderMaterial) => {
      mat.defines = defines;
      if (surface) Object.assign(mat.uniforms, surface);
      else {
        delete mat.uniforms.cwPatch;
        delete mat.uniforms.cwRect;
      }
      mat.needsUpdate = true;
    };
    apply(this.root.material);
    for (const layer of this.layers.values()) apply(layer.mesh.material);
  }
  update() {
    const base = this.root.material;
    for (const { mesh, body } of this.layers.values()) {
      const mat = mesh.material;
      // A different height cannot reuse the base plane's projection.
      const mirror = body.level === base.level ? base.uniforms.uReflSource : this.skyOnly;
      if (mirror) mat.uniforms.uReflSource = mirror;
      if (mat.defines !== this.root.material.defines) {
        mat.defines = this.root.material.defines;
        mat.needsUpdate = true;
      }
      const u = mat.uniforms;
      if (u.uSwellAmp) u.uSwellAmp.value = body.swellAmp();
      if (u.uSwellFade) u.uSwellFade.value.set(...(body.swellFade?.() ?? [1.5, 8]));
      const wind = body.windWaves?.();
      const r = T.MathUtils.degToRad(wind?.dirDeg ?? 0);
      u.uWindWaves?.value.set(Math.cos(r), Math.sin(r), wind?.amp ?? 0, wind?.shelter ?? 0);
      if (u.uFlowSpeed) u.uFlowSpeed.value = body.flowSpeed();
      if (u.uFlowOn) u.uFlowOn.value = Number(body.flowSpeed() > 0.001);
    }
  }
  private release(l: Layer) {
    l.handle.remove();
    l.mesh.removeFromParent();
    l.mesh.material.dispose();
    l.shore.dispose();
    l.map.dispose();
  }
  dispose() {
    for (const l of this.layers.values()) this.release(l);
    this.layers.clear();
  }
}
