/**
 * Surface groups inside track-collision.glb. Each mesh node is named "<group>/<source node name>",
 * for example "road/Object_25". Off-road nodes carry their surface too:
 * "offroad/grass/Object_21". The groups are decided by tools/config/collisionManifest.json.
 */
export const COLLISION_GROUP = Object.freeze({
  ROAD: 'road',
  PIT_LANE: 'pit-lane',
  /** Boundary walls (guardrail, wide walls, tyre walls, tree line). Solid, not a driving surface. */
  WALL: 'wall',
  /** Grass, gravel, run-off and kerb beside or on the road. The car can drive on it, with less grip. */
  OFFROAD: 'offroad',
});

/** Surfaces inside the offroad group. Each name is a key of GRIP in src/config.js. */
export const OFFROAD_SURFACE = Object.freeze({
  GRASS: 'grass',
  GRAVEL: 'gravel',
  KERB: 'kerb',
});

/** Surface of the road and pit lane. Its grip is GRIP.asphalt. */
export const ASPHALT = 'asphalt';

/** Groups the car drives on, for the road oracle and drop points. Walls are solid but are not road. */
export const DRIVABLE_GROUPS = new Set([COLLISION_GROUP.ROAD, COLLISION_GROUP.PIT_LANE]);

/** Every group the ground probe can hit: the road, the pit lane and the off-road ground. */
export const GROUND_GROUPS = new Set([...DRIVABLE_GROUPS, COLLISION_GROUP.OFFROAD]);

/** Keeps only the triangles on the road and pit lane. Triangles need a `group` field. */
export function drivableTriangles(triangles) {
  return triangles.filter((triangle) => DRIVABLE_GROUPS.has(triangle.group));
}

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

/**
 * Surface of a collision node, from its name: "offroad/grass/Object_21" is grass,
 * "road/Object_25" and "pit-lane/Object_24" are asphalt, "wall/Object_7" is wall.
 * @returns {string | null} a surface name, or null for an unknown group
 */
export function surfaceOf(nodeName) {
  const [group, surface] = nodeName.split(GROUP_SEPARATOR);
  if (group === COLLISION_GROUP.OFFROAD) return surface ?? null;
  if (group === COLLISION_GROUP.ROAD || group === COLLISION_GROUP.PIT_LANE) return ASPHALT;
  if (group === COLLISION_GROUP.WALL) return COLLISION_GROUP.WALL;
  return null;
}
