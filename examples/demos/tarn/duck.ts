import * as T from "three";
import { Model } from "../../props";

// A big yellow rubber duck, the classic bath toy: the passenger of every
// Tarn to Tide scene. A plump body on a flat moulded base, a raised tail,
// a big round head and a flat orange beak. The origin sits at the centre
// of the flat base so it rests level on a deck.
// A hollow vinyl toy floats high: the waterline sits just above the base.
export const draft = 0.05;
export function rubberDuck(scale = 1) {
  const m = new Model();
  const yellow = 0xffcc1f,
    orange = 0xf26a17;
  function oval(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    tilt = 0,
  ) {
    m.part(new T.SphereGeometry(1, 28, 18).scale(w, h, d).rotateX(tilt), color, x, y, z);
  }
  // Body: an egg cut flat at the bottom, so no round belly hangs below.
  const body = new T.SphereGeometry(1, 32, 20).scale(0.36, 0.27, 0.47);
  const p = body.attributes.position,
    n = body.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) + 0.15 > 0) continue;
    p.setY(i, -0.15);
    n.setXYZ(i, 0, -1, 0);
  }
  m.part(body, yellow, 0, 0.15, 0);
  // Raised tail, tipped up at the back.
  oval(0, 0.3, -0.4, 0.13, 0.08, 0.17, yellow, -0.75);
  // Moulded wings lie against the flanks.
  for (const s of [-1, 1]) oval(0.29 * s, 0.22, -0.04, 0.09, 0.12, 0.24, yellow, -0.25);
  // Big round head set forward on the body.
  oval(0, 0.53, 0.17, 0.25, 0.24, 0.24, yellow);
  // Flat beak in two lips.
  oval(0, 0.5, 0.43, 0.13, 0.028, 0.12, orange);
  oval(0, 0.468, 0.415, 0.105, 0.02, 0.1, orange);
  for (const s of [-1, 1]) {
    oval(0.125 * s, 0.6, 0.37, 0.042, 0.05, 0.03, 0x1d1a22);
    oval(0.132 * s, 0.615, 0.393, 0.012, 0.014, 0.008, 0xffffff);
  }
  const duck = m.mesh();
  // Glossy moulded vinyl.
  duck.material.roughness = 0.28;
  duck.scale.setScalar(scale);
  duck.name = "Rubber duck";
  duck.layers.enable(3);
  duck.castShadow = duck.receiveShadow = true;
  return duck;
}

// A small lantern standing on the deck beside the duck. Nobody holds it.
export function deckLantern() {
  const m = new Model();
  m.part(new T.CylinderGeometry(0.1, 0.11, 0.035, 8), 0x51331a, 0, 0.018, 0);
  m.part(new T.CylinderGeometry(0.083, 0.093, 0.038, 8), 0x744423, 0, 0.21, 0);
  m.part(new T.TorusGeometry(0.05, 0.009, 6, 14), 0x51331a, 0, 0.26, 0);
  for (const [x, z] of [
    [0.07, 0.07],
    [-0.07, 0.07],
    [0.07, -0.07],
    [-0.07, -0.07],
  ])
    m.part(new T.CylinderGeometry(0.009, 0.009, 0.17), 0x362518, x, 0.11, z);
  const lantern = m.mesh();
  lantern.name = "Deck lantern";
  lantern.castShadow = true;
  const glow = new T.Mesh(
    new T.CylinderGeometry(0.062, 0.062, 0.15, 8),
    new T.MeshBasicMaterial({ color: 0xffcf70, toneMapped: false }),
  );
  glow.position.y = 0.11;
  lantern.add(glow, new T.PointLight(0xffac4a, 0.63, 1.3));
  lantern.children[1].position.y = 0.11;
  return lantern;
}
