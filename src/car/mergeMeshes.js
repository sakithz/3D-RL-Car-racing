import { Box3, BufferAttribute, BufferGeometry, Mesh, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A merged part is cloned and has its normals recomputed when it is dented, so keep each one small
// enough that a crash does not stall the frame.
const MAX_VERTICES = 20000;
// Parts are grouped by position as well as material, so a dent only touches nearby geometry.
const CELLS = 3;

function bakedGeometry(node) {
  // Copy into plain attributes: glTF vertex data is usually interleaved, which cannot be merged directly.
  const geometry = new BufferGeometry();
  geometry.setIndex(new BufferAttribute(Uint32Array.from(node.geometry.index.array), 1));
  for (const [name, source] of Object.entries(node.geometry.attributes)) {
    const array = new Float32Array(source.count * source.itemSize);
    for (let i = 0; i < source.count; i++) {
      for (let c = 0; c < source.itemSize; c++) array[i * source.itemSize + c] = source.getComponent(i, c);
    }
    geometry.setAttribute(name, new BufferAttribute(array, source.itemSize));
  }
  geometry.applyMatrix4(node.matrixWorld);
  // A mirroring transform reverses triangle winding. Restore it, or the faces are culled inside out.
  if (node.matrixWorld.determinant() < 0) {
    const index = geometry.index;
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
    const tangent = geometry.attributes.tangent;
    if (tangent) for (let i = 0; i < tangent.count; i++) tangent.setW(i, -tangent.getW(i));
  }
  return geometry;
}

function signature(geometry) {
  return Object.entries(geometry.attributes)
    .map(([name, a]) => [name, a.itemSize].join(':'))
    .sort()
    .join('|');
}

/**
 * Replaces the static opaque meshes of a loaded scene with far fewer meshes, grouped by material and
 * position, to cut draw calls. Meshes named in `keep` are looked up by name later and stay as they
 * are, as do transparent meshes, which three.js sorts individually.
 */
export function mergeStaticMeshes(scene, keep = new Set()) {
  scene.updateMatrixWorld(true);
  const candidates = [];
  scene.traverse((node) => {
    if (!node.isMesh || node.isSkinnedMesh || node.children.length || keep.has(node.name)) return;
    const { material, geometry } = node;
    if (Array.isArray(material) || material.transparent || material.transmission > 0) return;
    if (!geometry.index || Object.keys(geometry.morphAttributes).length) return;
    candidates.push(node);
  });
  if (!candidates.length) return scene;

  const bounds = new Box3();
  const centres = candidates.map((node) => {
    const box = new Box3().setFromObject(node);
    bounds.union(box);
    return box.getCenter(new Vector3());
  });
  const size = bounds.getSize(new Vector3());
  const axis = size.x > size.z ? 'x' : 'z';
  const groups = new Map();
  candidates.forEach((node, i) => {
    const cell = Math.min(CELLS - 1, Math.floor(((centres[i][axis] - bounds.min[axis]) / (size[axis] || 1)) * CELLS));
    const key = [node.material.uuid, cell, signature(node.geometry)].join('/');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  });

  let next = 0;
  for (const nodes of groups.values()) {
    const batches = [[]];
    let vertices = 0;
    for (const node of nodes) {
      const count = node.geometry.attributes.position.count;
      if (vertices + count > MAX_VERTICES && batches.at(-1).length) {
        batches.push([]);
        vertices = 0;
      }
      batches.at(-1).push(node);
      vertices += count;
    }
    for (const batch of batches) {
      if (batch.length < 2) continue;
      const parts = batch.map(bakedGeometry);
      const geometry = mergeGeometries(parts, false);
      for (const part of parts) part.dispose();
      if (!geometry) continue;
      const mesh = new Mesh(geometry, batch[0].material);
      mesh.name = `merged-${next++}`;
      for (const node of batch) node.removeFromParent();
      scene.add(mesh);
    }
  }
  scene.updateMatrixWorld(true);
  return scene;
}
