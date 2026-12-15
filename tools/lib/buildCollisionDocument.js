import { Document } from '@gltf-transform/core';
import { ROLE } from './collisionManifest.js';
import { createIndexedMesh } from './indexedMesh.js';
import { assignGroups } from './regionRules.js';
import { worldTriangles } from './worldTriangles.js';

const scalePoint = (point, scale) => [point[0] * scale, point[1] * scale, point[2] * scale];

/**
 * Builds the collision document: geometry only, in metres, Y-up.
 * One node per surface group of each collision mesh, named "<group>/<source node>".
 * No materials and no textures.
 *
 * @param {{ node: object, materialName: string }[]} trackMeshes meshes of the raw model
 * @param {object} manifest collision manifest
 * @param {number} metresPerSourceUnit scale from src/config.js
 */
export function buildCollisionDocument(trackMeshes, manifest, metresPerSourceUnit) {
  const entryByMaterial = new Map(manifest.meshes.map((entry) => [entry.material, entry]));
  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene('track-collision');
  const report = { triangles: {}, removedByRegion: {} };

  for (const { node, materialName } of trackMeshes) {
    const entry = entryByMaterial.get(materialName);
    if (entry.role !== ROLE.COLLISION) continue;

    const triangles = worldTriangles(node);
    const { groups, removedByRegion } = assignGroups(triangles, entry, manifest.regions);
    for (const [id, count] of Object.entries(removedByRegion)) {
      report.removedByRegion[id] = (report.removedByRegion[id] ?? 0) + count;
    }

    const meshByGroup = new Map();
    triangles.forEach((triangle, index) => {
      const group = groups[index];
      if (group === null) return;
      if (!meshByGroup.has(group)) meshByGroup.set(group, createIndexedMesh());
      const [a, b, c] = triangle.map((point) => scalePoint(point, metresPerSourceUnit));
      meshByGroup.get(group).addTriangle(a, b, c);
    });

    for (const [group, indexedMesh] of meshByGroup) {
      const { positions, indices } = indexedMesh.toArrays();
      const primitive = document
        .createPrimitive()
        .setAttribute('POSITION', document.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
        .setIndices(document.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer));
      const name = `${group}/${node.getName()}`;
      const mesh = document.createMesh(name).addPrimitive(primitive);
      scene.addChild(document.createNode(name).setMesh(mesh));
      report.triangles[group] = (report.triangles[group] ?? 0) + indexedMesh.triangleCount;
    }
  }
  return { document, report };
}
