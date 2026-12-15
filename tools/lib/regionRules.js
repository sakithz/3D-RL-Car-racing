import { COLLISION_GROUP } from '../../src/track/collisionGroups.js';
import { REGION_ACTION, REGION_TYPE } from './collisionManifest.js';
import { findPieces, pieceNearest, triangleCentre } from './meshPieces.js';

function insidePolygon(polygon, x, z) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Returns a function (triangleIndex) => true when the region covers that triangle. */
function buildMembership(region, triangles) {
  if (region.type === REGION_TYPE.POLYGON) {
    return (index) => {
      const [x, z] = triangleCentre(triangles[index]);
      return insidePolygon(region.polygon, x, z);
    };
  }
  const pieceIds = findPieces(triangles);
  const target = pieceNearest(triangles, pieceIds, region.seed);
  return (index) => pieceIds[index] === target;
}

/**
 * Decides, for each triangle of one collision mesh, which surface group it
 * belongs to, or null when a region excludes it.
 * Coordinates are in source-file units, as the manifest regions are.
 * @param {number[][][]} triangles source-unit world triangles of one mesh
 * @param {{ material: string, group: string }} entry manifest entry of that mesh
 * @param {object[]} regions manifest regions
 * @returns {{ groups: (string|null)[], removedByRegion: Record<string, number> }}
 */
export function assignGroups(triangles, entry, regions) {
  const groups = triangles.map(() => entry.group);
  const removedByRegion = {};

  for (const region of regions) {
    if (region.type === REGION_TYPE.PIECE && region.material !== entry.material) continue;
    const covers = buildMembership(region, triangles);
    for (let index = 0; index < triangles.length; index++) {
      if (groups[index] === null || !covers(index)) continue;
      if (region.action === REGION_ACTION.EXCLUDE) {
        groups[index] = null;
        removedByRegion[region.id] = (removedByRegion[region.id] ?? 0) + 1;
      } else if (region.action === REGION_ACTION.GROUP && entry.group === COLLISION_GROUP.ROAD) {
        // Group regions carve drivable pieces (for example the pit lane). Walls and terrain
        // inside the same polygon must keep their own group.
        groups[index] = region.group;
      }
    }
  }
  return { groups, removedByRegion };
}
