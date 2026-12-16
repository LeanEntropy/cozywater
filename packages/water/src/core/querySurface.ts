import type * as T from "three";
import type { WaterQueries } from "./queries.js";
export abstract class QuerySurface {
  abstract readonly queries: WaterQueries;
  sample(x: number, z: number) {
    return this.queries.sample(x, z);
  }
  heightAt(x: number, z: number) {
    return this.queries.heightAt(x, z);
  }
  depthAt(x: number, z: number) {
    return this.queries.depthAt(x, z);
  }
  normalAt(x: number, z: number, out?: T.Vector3) {
    return this.queries.normalAt(x, z, out);
  }
  velocityAt(x: number, z: number, out?: T.Vector2) {
    return this.queries.velocityAt(x, z, out);
  }
  shoreDistanceAt(x: number, z: number) {
    return this.queries.shoreDistanceAt(x, z);
  }
}
