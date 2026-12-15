import { NodeIO } from '@gltf-transform/core';
import { KHRMaterialsSpecular } from '@gltf-transform/extensions';

/** Reads a GLB with the extensions the Spa model declares. */
export async function readTrackDocument(filePath) {
  const io = new NodeIO().registerExtensions([KHRMaterialsSpecular]);
  return io.read(filePath);
}
