import { planeLamps, spaLamps } from '../track/roadLamps.js';
import manifest from '../../tools/config/collisionManifest.json' with { type: 'json' };
import { BufferAttribute } from 'three';
import R from '@dimforge/rapier3d-compat';
import { SAFETY, TRACK } from '../config.js';
import { ASPHALT, COLLISION_GROUP, surfaceOf } from '../track/collisionGroups.js';
import { catchAllTop, createRoadDistance } from '../track/respawnRule.js';
import { addVoidBarriers, boundaryEdges, edgesNeedingBarrier } from './voidBarriers.js';
import { addRoadLamps } from './lampSystem.js';
import { createNearestRoad } from '../track/nearestRoad.js';

const barriers = new Map(manifest.meshes.filter(entry => entry.group === 'wall').map(({ node, material }) => {
  const type = /twall/.test(material) ? 'tyres' : /grdrl/.test(material) ? 'guardrail' : /pinewall/.test(material) ? 'trees' : 'wall';
  return [node, type];
}));

/** Triangles of an indexed mesh as [a, b, c] corners, each an [x, y, z] array. */
function trianglesOf(indices, positions) {
  const triangles = [];
  for (let i = 0; i < indices.length; i += 3) {
    triangles.push([0, 1, 2].map((corner) => {
      const v = indices[i + corner] * 3;
      return [positions.array[v], positions.array[v + 1], positions.array[v + 2]];
    }));
  }
  return triangles;
}

export function addPlane(world) {
  const walls = new Map();
  const lamps = addRoadLamps(world, planeLamps, walls);
  const plane = world.createCollider(R.ColliderDesc.cuboid(500, 1, 500).setTranslation(0, -1, 0));
  // Same shape as addSpa's spawn: one asphalt surface, no catch-all, no distance limit.
  return {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    walls,
    lamps,
    groundSurfaces: new Map([[plane.handle, ASPHALT]]),
    roadDistance: () => 0,
    floorY: -Infinity,
  };
}

/**
 * Adds one trimesh collider per collision node and an invisible catch-all ground below the lowest
 * vertex, so a fast object that gets through any seam lands there and is reset, not lost.
 *
 * The returned spawn point comes with `groundSurfaces`: a Map from collider handle to surface name
 * ("asphalt", "grass", "gravel", "kerb"). The car's ground probe reads it to find the surface under
 * a hit. Walls are colliders but are not in the map.
 */
// Collision vertices are already in metres. Only the spawn coordinates use source units.
export function addSpa(world, track, { lamps: withLamps = true } = {}) {
  const scale = TRACK.metresPerSourceUnit;
  track.updateMatrixWorld(true);
  const groundSurfaces = new Map();
  const walls = new Map();
  const roadTriangles = [];
  const groundTriangles = [];
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, minZ: Infinity, maxZ: -Infinity };
  track.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const name = mesh.userData.name ?? mesh.name;
    const surface = surfaceOf(name);
    if (surface === null) return;
    const geometry = mesh.geometry;
    const positions = new BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3);
    for (let i = 0; i < positions.count; i++)
      positions.setXYZ(
        i,
        geometry.attributes.position.getX(i),
        geometry.attributes.position.getY(i),
        geometry.attributes.position.getZ(i),
      );
    positions.applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      bounds.minX = Math.min(bounds.minX, positions.getX(i));
      bounds.maxX = Math.max(bounds.maxX, positions.getX(i));
      bounds.minY = Math.min(bounds.minY, positions.getY(i));
      bounds.minZ = Math.min(bounds.minZ, positions.getZ(i));
      bounds.maxZ = Math.max(bounds.maxZ, positions.getZ(i));
    }
    const indices = geometry.index
      ? new Uint32Array(geometry.index.array)
      : Uint32Array.from({ length: positions.count }, (_, i) => i);
    // FIX_INTERNAL_EDGES stops fast objects catching on the edges between flat triangles (ghost bumps).
    const collider = world.createCollider(
      R.ColliderDesc.trimesh(positions.array, indices, R.TriMeshFlags.FIX_INTERNAL_EDGES),
    );
    if (surface === COLLISION_GROUP.WALL) walls.set(collider.handle, barriers.get(name.split('/')[1]) ?? 'wall');
    else groundSurfaces.set(collider.handle, surface);
    const corners = trianglesOf(indices, positions);
    for (const triangle of corners) if (surface !== COLLISION_GROUP.WALL) groundTriangles.push(triangle);
    if (surface === ASPHALT) for (const triangle of corners) roadTriangles.push(triangle);
  });
  const floorY = catchAllTop(bounds.minY);
  // The training profile has no lamp posts: no bodies, no colliders, and no lamp state to carry over.
  const lamps = withLamps ? addRoadLamps(world, spaLamps, walls) : null;
  addCatchAllGround(world, bounds);
  world.step();
  // Invisible barriers where the ground ends, so a car stops at the edge instead of falling to the catch-all.
  const hasGroundAt = (x, z) => {
    const hit = world.castRay(new R.Ray({ x, y: 2000, z }, { x: 0, y: -1, z: 0 }), 4000, true);
    return hit !== null && (groundSurfaces.has(hit.collider.handle)
      || (walls.has(hit.collider.handle) && walls.get(hit.collider.handle) !== 'lamp'));
  };
  addVoidBarriers(R, world, edgesNeedingBarrier(boundaryEdges(groundTriangles), hasGroundAt), walls);
  const [x, z] = TRACK.startLine.source.map((value) => value * scale);
  const ray = new R.Ray({ x, y: 2000, z }, { x: 0, y: -1, z: 0 });
  const hit = world.castRay(ray, 4000, true, undefined, undefined, undefined, undefined, (collider) =>
    groundSurfaces.get(collider.handle) === ASPHALT,
  );
  if (!hit) throw new Error('No road at Spa spawn');
  return {
    x,
    y: 2000 - hit.timeOfImpact,
    z,
    yaw: TRACK.startLine.headingRad,
    groundSurfaces,
    walls,
    lamps,
    /** Plan metres from a point to the nearest road or pit lane; Infinity beyond the respawn limit. */
    roadDistance: createRoadDistance(roadTriangles),
    /** Pose on the asphalt nearest to (x, z), for relocating the car on request. */
    nearestRoad: createNearestRoad(roadTriangles),
    /** Top of the invisible catch-all. A car below it is lost. */
    floorY,
  };
}

/** Invisible slab under the whole track, with its top SAFETY.catchAllDepthMetres below the lowest vertex. */
function addCatchAllGround(world, { minX, maxX, minY, minZ, maxZ }) {
  const margin = SAFETY.catchAllMarginMetres;
  const halfX = (maxX - minX) / 2 + margin;
  const halfZ = (maxZ - minZ) / 2 + margin;
  const halfY = 0.5;
  const top = catchAllTop(minY);
  world.createCollider(
    R.ColliderDesc.cuboid(halfX, halfY, halfZ).setTranslation((minX + maxX) / 2, top - halfY, (minZ + maxZ) / 2),
  );
}
