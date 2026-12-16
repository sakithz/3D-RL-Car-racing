/** Off-road triangles (kerb, grass, gravel) from the collision file, grouped by surface, in metres. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { ASSET_PATHS } from '../../src/config.js';
import { COLLISION_GROUP, OFFROAD_SURFACE } from '../../src/track/collisionGroups.js';
import { resolveProjectPath } from './projectPaths.js';
import { worldTriangles } from './worldTriangles.js';

/** @returns {Promise<Record<string, number[][][]>>} surface name to its triangles */
export async function loadOffroadSurfaces() {
  const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(resolveProjectPath(ASSET_PATHS.processedCollision));
  const meshNodes = document.getRoot().listNodes().filter((node) => node.getMesh());
  return Object.fromEntries(Object.values(OFFROAD_SURFACE).map((surface) => [
    surface,
    meshNodes
      .filter((node) => node.getName().startsWith(`${COLLISION_GROUP.OFFROAD}/${surface}/`))
      .flatMap((node) => worldTriangles(node)),
  ]));
}
