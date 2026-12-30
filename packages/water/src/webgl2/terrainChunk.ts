import type * as T from "three";
import { inject } from "./hooks.js";
import type { createShore } from "./swash.js";

/** The run-up as definitions for a host's own terrain shader (Water.terrainSwashChunk). */
export function terrainChunk({ bankFilm }: ReturnType<typeof createShore>) {
  const shader = {
    vertexShader: "void cwSwashVertex(vec3 transformed){\n#include <begin_vertex>\n}",
    fragmentShader:
      "void cwSwashFragment(inout vec3 outgoingLight){\n#include <opaque_fragment>\n}",
    uniforms: {},
  } as T.WebGLProgramParametersWithUniforms;
  bankFilm(shader, true);
  return {
    uniforms: shader.uniforms,
    vertex: inject(shader.vertexShader, "#include <begin_vertex>", ""),
    fragment: `#define CW_CONTROLS 1\n${inject(shader.fragmentShader, "#include <opaque_fragment>", "")}\n#undef shorePoint\n`,
  };
}
