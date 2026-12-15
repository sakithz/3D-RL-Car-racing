import { Box3, Float32BufferAttribute, Matrix4, Vector3 } from 'three';

// Store only damaged parts. A fresh view after a car swap reuses these copies,
// while the imported GLB stays pristine for repairs.
export function createBodyDamage(model, panels) {
  const point = new Vector3();
  const offset = new Vector3();
  const vertex = new Vector3();
  const original = new Vector3();
  const normal = new Vector3();
  const transform = new Matrix4();
  const inverse = new Matrix4();
  const bounds = new Box3();

  function attach(part, panel) {
    part.geometry = panel.geometry;
    if (panel.material) part.material = panel.material;
  }
  for (const part of model.children) {
    const panel = panels.get(part.name);
    if (panel) attach(part, panel);
  }

  function dent({ point: contact, outward, amount }) {
    if (!(amount > 0)) return;
    point.copy(contact);
    normal.copy(outward).normalize();
    const strength = Math.min(1, Math.sqrt(amount / 45));
    const radius = 0.58 + 0.83 * strength;
    const depth = 0.48 * strength;
    model.updateMatrix();

    // Work in chassis space so adjacent pieces with different GLB transforms
    // fold along the same crease. Wheel and steering pivots live outside model.
    for (const part of model.children) {
      part.updateMatrix();
      transform.multiplyMatrices(model.matrix, part.matrix);
      const geometry = part.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      bounds.copy(geometry.boundingBox).applyMatrix4(transform);
      if (bounds.distanceToPoint(point) > radius) continue;
      inverse.copy(transform).invert();
      let panel = panels.get(part.name);
      let changed = false;
      const positions = geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(transform);
        offset.subVectors(vertex, point);
        const distance = offset.lengthSq() / (radius * radius);
        if (distance >= 1) continue;
        if (!panel) {
          const copy = geometry.clone();
          // The lights controller owns the live material groups on lamp lenses.
          // Deform their geometry while keeping each view's active lamp materials.
          const material = Array.isArray(part.material) ? null : part.material.clone();
          if (!copy.attributes.color) {
            copy.setAttribute(
              'color',
              new Float32BufferAttribute(new Float32Array(positions.count * 3).fill(1), 3),
            );
          }
          if (material) material.vertexColors = true;
          panel = { source: geometry, paint: part.material, geometry: copy, material };
          panels.set(part.name, panel);
          attach(part, panel);
        }
        const weight = (1 - distance) ** 2;
        const fold = Math.sin(24 * offset.y + 7 * offset.x + 11 * offset.z);
        const crush = depth * weight;
        vertex.addScaledVector(normal, -crush * (1 + 0.23 * fold));
        vertex.y += crush * (0.34 + 0.18 * fold);
        // Cap cumulative displacement so repeated hits cannot push a panel
        // through the cabin or out the other side.
        original.fromBufferAttribute(panel.source.attributes.position, i).applyMatrix4(transform);
        vertex.sub(original).clampLength(0, 0.55).add(original).applyMatrix4(inverse);
        const { position, color } = panel.geometry.attributes;
        position.setXYZ(i, vertex.x, vertex.y, vertex.z);
        const shade = 1 - weight * strength * (0.55 + 0.28 * fold);
        color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade);
        changed = true;
      }
      if (changed) {
        const copy = panel.geometry;
        copy.attributes.position.needsUpdate = true;
        copy.attributes.color.needsUpdate = true;
        copy.computeVertexNormals();
        copy.computeBoundingBox();
        copy.computeBoundingSphere();
      }
    }
  }

  function repair() {
    for (const part of model.children) {
      const panel = panels.get(part.name);
      if (!panel) continue;
      part.geometry = panel.source;
      if (panel.material) part.material = panel.paint;
      panel.geometry.dispose();
      panel.material?.dispose();
    }
    panels.clear();
  }
  return { dent, repair };
}
