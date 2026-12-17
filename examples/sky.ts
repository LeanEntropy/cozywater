import * as T from "three";

// The glow fades to the fog colour before the edge of the water plane.
export function addSky(scene: T.Scene, camera: T.Camera, sun: T.DirectionalLight, golden: boolean) {
  scene.fog = new T.FogExp2(golden ? "#ffbf88" : "#c2dfeb", 0.038);

  // A painted sky dome uses the same horizon colour and sun direction.
  const sky = new T.SphereGeometry(200, 128, 96);
  const vertices = sky.attributes.position;
  const colors = new T.BufferAttribute(new Float32Array(vertices.count * 3), 3);
  const direction = sun.position.clone().normalize();
  const zenith = new T.Color(golden ? "#926787" : "#397fbd");
  const glow = new T.Color(golden ? "#ffba48" : "#fff2cf");
  for (let i = 0; i < vertices.count; i++) {
    const ray = new T.Vector3().fromBufferAttribute(vertices, i).normalize();
    const color = scene.fog.color.clone().lerp(zenith, T.MathUtils.smoothstep(ray.y, 0, 0.32));
    color.add(
      glow
        .clone()
        .multiplyScalar(
          (golden ? 0.68 : 0.22) *
            T.MathUtils.smoothstep(ray.y, 0, 0.09) *
            Math.max(0, direction.dot(ray)) ** 95,
        ),
    );
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  sky.setAttribute("color", colors);
  const dome = new T.Mesh(
    sky,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false }),
  );
  const disc = new T.Mesh(new T.SphereGeometry(4), new T.MeshBasicMaterial({ fog: false }));
  disc.position.copy(direction).multiplyScalar(175);
  dome.add(disc);
  scene.add(dome);
  dome.position.copy(camera.position);
  return dome;
}
