import { createPlanIndex } from './planIndex.js';
import { triangleCentre } from './meshPieces.js';

/**
 * For pieces that have `entry.nearRoadMetres`, keeps a triangle as collision only when its
 * centre is within that many metres of the drivable road; the rest become visual (group null).
 * Uses plan distance, metres.
 * @returns {Record<string, { kept: number, dropped: number }>} counts per piece name
 */
export function applyNearRoadRule(pieces, drivableGroups) {
  const roadTriangles = [];
  for (const piece of pieces) {
    piece.triangles.forEach((triangle, index) => {
      if (drivableGroups.has(piece.groups[index])) roadTriangles.push(triangle);
    });
  }
  const road = createPlanIndex(roadTriangles);

  const counts = {};
  for (const piece of pieces) {
    const limit = piece.entry.nearRoadMetres;
    if (limit === undefined) continue;
    let kept = 0;
    piece.groups = piece.triangles.map((triangle) => {
      const [x, z] = triangleCentre(triangle);
      const near = road.distanceTo(x, z, limit) <= limit;
      if (near) kept++;
      return near ? piece.entry.group : null;
    });
    counts[piece.name] = { kept, dropped: piece.triangles.length - kept };
  }
  return counts;
}
