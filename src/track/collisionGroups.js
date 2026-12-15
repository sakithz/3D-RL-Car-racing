/**
 * Surface groups inside track-collision.glb. Each mesh node is named
 * "<group>/<source node name>", for example "road/Object_25".
 * The groups are decided by tools/config/collisionManifest.json.
 */
export const COLLISION_GROUP = Object.freeze({
  ROAD: 'road',
  PIT_LANE: 'pit-lane',
});

const GROUP_SEPARATOR = '/';

/**
 * Original node name of a collision mesh. Three.js strips "/" from `mesh.name`,
 * so the loader keeps the real name in `userData.name`.
 */
export function collisionMeshName(mesh) {
  return mesh.userData.name ?? mesh.name;
}

export function collisionGroupOf(mesh) {
  return collisionMeshName(mesh).split(GROUP_SEPARATOR)[0];
}
