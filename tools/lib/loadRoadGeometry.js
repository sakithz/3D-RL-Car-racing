/** Road triangles and the barriers standing on or beside them, from the collision file. */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { ASSET_PATHS } from '../../src/config.js';
import { COLLISION_GROUP } from '../../src/track/collisionGroups.js';
import { barrierSegments } from './barriers.js';
import { resolveProjectPath } from './projectPaths.js';
import { createRoadSpans } from './roadSpans.js';
import { worldTriangles } from './worldTriangles.js';

/**
 * @param {typeof import('./centrelineConfig.js').CENTRELINE_BUILD} config
 * @returns {Promise<{ road: number[][][], barriers: number[][][] }>}
 *   road: triangles of the road group only; barriers: [[x, z], [x, z]] plan segments
 */
export async function loadRoadGeometry(config) {
  const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(resolveProjectPath(ASSET_PATHS.processedCollision));
  const trianglesIn = (group) => document.getRoot().listNodes()
    .filter((node) => node.getMesh() && node.getName().split('/')[0] === group)
    .flatMap((node) => worldTriangles(node));
  const road = trianglesIn(COLLISION_GROUP.ROAD);
  const spans = createRoadSpans(road, config.spans);
  return { road, barriers: barrierSegments(trianglesIn(COLLISION_GROUP.WALL), spans.heightAt, config.barriers) };
}
