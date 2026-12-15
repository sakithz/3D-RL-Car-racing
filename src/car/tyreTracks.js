import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial, Vector3 } from 'three';

const colours = { grass: new Color(0x342c14), gravel: new Color(0x50321d), asphalt: new Color(0x111111) };
const RUBBER = colours.asphalt;
const REAR_WHEELS = [2, 3];
/** Length (m) of one burnout smudge, laid along the car so neighbouring smudges overlap. */
const SMUDGE_LENGTH = 0.35;
const SURFACE_OFFSET = 0.009;

// One bounded ring of tread strips shared by all wheels. Keep old trails when
// the car resets, but never connect them across a teleport or a surface change.
export function createTyreTracks(capacity = 4096) {
  const geometry = new BufferGeometry();
  const positions = new BufferAttribute(new Float32Array(capacity * 18), 3).setUsage(DynamicDrawUsage);
  const tint = new BufferAttribute(new Float32Array(capacity * 18), 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('color', tint);
  geometry.setDrawRange(0, 0);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({
    side: DoubleSide, vertexColors: true, transparent: true, opacity: 0.48,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  }));
  mesh.frustumCulled = false;
  // Spa grass and gravel use BLEND, so draw tracks after the terrain but still depth-test them.
  mesh.renderOrder = 1;
  const last = Array(4).fill(null);
  let count = 0;

  // Writes one quad strip between the previous edge and the new edge, in the given colour.
  function writeStrip(startLeft, startRight, left, right, colour) {
    const offset = (count++ % capacity) * 6;
    [startLeft, startRight, left, left, startRight, right].forEach((vertex, j) => {
      positions.setXYZ(offset + j, vertex.x, vertex.y, vertex.z);
      tint.setXYZ(offset + j, colour.r, colour.g, colour.b);
    });
    for (const buffer of [positions, tint]) {
      buffer.addUpdateRange(offset * 3, 18);
      buffer.needsUpdate = true;
    }
    geometry.setDrawRange(0, Math.min(count, capacity) * 6);
  }

  function update(car) {
    car.surfaces.forEach((surface, i) => {
      const colour = colours[surface];
      if (!colour || surface === 'asphalt') {
        last[i] = null;
        return;
      }
      const normal = new Vector3().copy(car.controller.wheelContactNormal(i));
      const point = new Vector3().copy(car.controller.wheelContactPoint(i)).addScaledVector(normal, SURFACE_OFFSET);
      const prev = last[i];
      if (!prev || prev.surface !== surface || prev.point.distanceTo(point) > 2) {
        last[i] = { point, surface };
        return;
      }
      if (point.distanceTo(prev.point) < 0.13) return;
      const side = point.clone().sub(prev.point).cross(normal).normalize().multiplyScalar(car.spec.wheels[i].width * 0.44);
      const left = point.clone().sub(side);
      const right = point.clone().add(side);
      const startLeft = prev.left ?? prev.point.clone().sub(side);
      const startRight = prev.right ?? prev.point.clone().add(side);
      writeStrip(startLeft, startRight, left, right, colour);
      last[i] = { point, surface, left, right };
    });
  }

  /**
   * Black rubber smudges under the rear tyres while the car burns out. A burnout stays in place,
   * so each frame lays a short strip across the rear tyre, which builds up into a dark patch.
   * @param {number} level burnout strength from 0 to 1; nothing is laid below a small threshold
   */
  function burnout(car, level, orientation) {
    if (level < 0.05) return;
    const forward = new Vector3(0, 0, 1).applyQuaternion(orientation);
    const across = new Vector3(1, 0, 0).applyQuaternion(orientation);
    for (const i of REAR_WHEELS) {
      if (car.surfaces[i] !== 'asphalt' || !car.controller.wheelIsInContact(i)) continue;
      const normal = new Vector3().copy(car.controller.wheelContactNormal(i));
      const point = new Vector3().copy(car.controller.wheelContactPoint(i)).addScaledVector(normal, SURFACE_OFFSET);
      const half = forward.clone().multiplyScalar(SMUDGE_LENGTH / 2);
      const side = across.clone().multiplyScalar(car.spec.wheels[i].width * 0.44 * level);
      const back = point.clone().sub(half);
      const front = point.clone().add(half);
      writeStrip(back.clone().sub(side), back.clone().add(side), front.clone().sub(side), front.clone().add(side), RUBBER);
    }
  }

  return { mesh, update, burnout, disconnect: () => last.fill(null) };
}
