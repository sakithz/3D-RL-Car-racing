import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial, Vector3 } from 'three';

const colours = { grass: new Color(0x342c14), gravel: new Color(0x50321d) };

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

  function update(car) {
    car.surfaces.forEach((surface, i) => {
      const colour = colours[surface];
      if (!colour) {
        last[i] = null;
        return;
      }
      const normal = new Vector3().copy(car.controller.wheelContactNormal(i));
      const point = new Vector3().copy(car.controller.wheelContactPoint(i)).addScaledVector(normal, 0.009);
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
      last[i] = { point, surface, left, right };
    });
  }
  return { mesh, update, disconnect: () => last.fill(null) };
}
