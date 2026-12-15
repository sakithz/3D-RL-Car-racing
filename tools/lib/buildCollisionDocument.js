import { Document } from '@gltf-transform/core';
import { DRIVABLE_GROUPS } from '../../src/track/collisionGroups.js';
import { ROLE } from './collisionManifest.js';
import { createIndexedMesh } from './indexedMesh.js';
import { applyNearRoadRule } from './nearRoad.js';
import { bridgeSeams } from './seamBridge.js';
import { createRacingLineTest } from './lapPath.js';
import { assignGroups } from './regionRules.js';
import { worldTriangles } from './worldTriangles.js';

const scalePoint = (point, scale) => [point[0] * scale, point[1] * scale, point[2] * scale];

/**
 * Builds the collision document: geometry only, in metres, Y-up.
 * One node per surface group of each collision mesh, named "<group>/<source node>".
 * No materials and no textures.
 *
 * Passes: group each triangle by region rules (source units), scale to metres,
 * then apply near-road rules and bridge the seams between drivable pieces.
 *
 * @param {{ node: object, materialName: string }[]} trackMeshes meshes of the raw model
 * @param {object} manifest collision manifest
 * @param {number} metresPerSourceUnit scale from src/config.js
 */
export function buildCollisionDocument(trackMeshes, manifest, metresPerSourceUnit) {
  const entryByMaterial = new Map(manifest.meshes.map((entry) => [entry.material, entry]));
  const report = { triangles: {}, removedByRegion: {}, nearRoad: {}, seams: null };

  const pieces = [];
  for (const { node, materialName } of trackMeshes) {
    const entry = entryByMaterial.get(materialName);
    if (entry.role !== ROLE.COLLISION) continue;

    const sourceTriangles = worldTriangles(node);
    const { groups, removedByRegion } = assignGroups(sourceTriangles, entry, manifest.regions);
    for (const [id, count] of Object.entries(removedByRegion)) {
      report.removedByRegion[id] = (report.removedByRegion[id] ?? 0) + count;
    }
    const triangles = sourceTriangles.map((triangle) => triangle.map((point) => scalePoint(point, metresPerSourceUnit)));
    pieces.push({ name: node.getName(), node, entry, triangles, groups });
  }

  Object.assign(report.nearRoad, applyNearRoadRule(pieces, DRIVABLE_GROUPS));
  report.seams = bridgeSeams(pieces, DRIVABLE_GROUPS, { nearLap: createRacingLineTest(metresPerSourceUnit) });

  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene('track-collision');

  for (const { node, entry, groups, triangles } of pieces) {
    const surfaceSegment = entry.surface ? `${entry.surface}/` : '';
    const meshByGroup = new Map();
    triangles.forEach((triangle, index) => {
      const group = groups[index];
      if (group === null) return;
      if (!meshByGroup.has(group)) meshByGroup.set(group, createIndexedMesh());
      meshByGroup.get(group).addTriangle(...triangle);
    });

    for (const [group, indexedMesh] of meshByGroup) {
      const { positions, indices } = indexedMesh.toArrays();
      const primitive = document
        .createPrimitive()
        .setAttribute('POSITION', document.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
        .setIndices(document.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer));
      const name = `${group}/${surfaceSegment}${node.getName()}`;
      const mesh = document.createMesh(name).addPrimitive(primitive);
      scene.addChild(document.createNode(name).setMesh(mesh));
      const label = entry.surface ? `${group}/${entry.surface}` : group;
      report.triangles[label] = (report.triangles[label] ?? 0) + indexedMesh.triangleCount;
    }
  }
  return { document, report };
}
