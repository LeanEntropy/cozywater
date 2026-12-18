import * as THREE from "three";
export function polarGrid(
  segs = 144,
  rMax = 4600,
  near = 0.045,
  far = 0.2,
  minStep = 0.25,
): THREE.BufferGeometry {
  const radii: number[] = [];
  let r = minStep;
  while (r < rMax) {
    radii.push(r);
    const k = near + (far - near) * Math.min(1, Math.max(0, (r - 60) / 500));
    r += Math.max(minStep, r * k);
  }
  radii.push(rMax);
  return rings(radii, segs);
}

/** The surface grid: square cells of `38.4 / segs` metres around the camera that grow with
 * distance (arc = radial step), so a wave of a given length keeps the same samples per crest
 * on every ring. Past the reach of the shortest waves (cells over 1.5 m) the rings open up as
 * in polarGrid. userData.spacing = [least step, step per metre]: the shader's uGrid. */
export function surfaceGrid(segs: number, rMax = 230): THREE.BufferGeometry {
  const minStep = 38.4 / segs;
  const perMetre = (2 * Math.PI) / segs;
  const radii: number[] = [];
  let r = minStep;
  while (r < rMax) {
    radii.push(r);
    const cell = r * perMetre;
    r += Math.max(minStep, cell * (1 + 9 * Math.min(1, Math.max(0, (cell - 1.5) / 3))));
  }
  radii.push(rMax);
  const g = rings(radii, segs);
  g.userData.spacing = [minStep, perMetre];
  return g;
}

function rings(radii: number[], segs: number): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0];
  const idx: number[] = [];
  for (const rr of radii) {
    for (let j = 0; j < segs; j++) {
      const t = (j / segs) * Math.PI * 2;
      pos.push(Math.cos(t) * rr, 0, Math.sin(t) * rr);
    }
  }
  for (let j = 0; j < segs; j++) idx.push(0, 1 + ((j + 1) % segs), 1 + j);
  for (let i = 1; i < radii.length; i++) {
    const o0 = 1 + (i - 1) * segs;
    const o1 = 1 + i * segs;
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      idx.push(o0 + j, o0 + j1, o1 + j, o0 + j1, o1 + j1, o1 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // ring radii for polarGridSkip (the index is ring-major: the centre fan, then one quad
  // band per ring, inside out)
  g.userData.ringRadii = radii;
  g.userData.segs = segs;
  return g;
}
