import { classifySurface } from '../../src/track/surfaceClassifier.js';

/**
 * One entry per mesh node in the document.
 * @typedef {{ node: object, materialName: string, surface: string }} TrackMesh
 */

/** @returns {TrackMesh[]} */
export function listTrackMeshes(document) {
  return document
    .getRoot()
    .listNodes()
    .filter((node) => node.getMesh())
    .map((node) => {
      const primitive = node.getMesh().listPrimitives()[0];
      const materialName = primitive.getMaterial()?.getName() ?? '';
      return { node, materialName, surface: classifySurface(materialName) };
    });
}

/** @returns {Map<string, TrackMesh[]>} meshes grouped by surface type */
export function groupBySurface(trackMeshes) {
  const groups = new Map();
  for (const mesh of trackMeshes) {
    if (!groups.has(mesh.surface)) groups.set(mesh.surface, []);
    groups.get(mesh.surface).push(mesh);
  }
  return groups;
}
