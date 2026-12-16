import { TRACK } from '../../config.js';
import { COLLISION_GROUP, drivableTriangles } from '../../track/collisionGroups.js';
import { LAP_WAYPOINTS } from '../../../tools/lib/lapWaypoints.js';
import { DROP_POINTS } from './testSettings.js';

const centreOf = ({ a, b, c }) => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];

function areaOf({ a, b, c }) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
}

const planDistance = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);

function nearestTriangle(triangles, x, z) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const triangle of triangles) {
    const distance = planDistance(centreOf(triangle), [x, 0, z]);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = triangle;
    }
  }
  return nearest;
}

const toPoint = (name, triangle) => {
  const [x, y, z] = centreOf(triangle);
  return { name, x, y, z, group: triangle.group };
};

/**
 * Chooses the places objects are dropped: one per lap waypoint, plus the start
 * line, the steepest slope, the hairpin spur and the pit lane.
 * Every point is the centre of a real road triangle, so it is always on the road.
 *
 * @param {{ a: number[], b: number[], c: number[], group: string }[]} triangles from collectTriangles
 * @returns {{ name: string, x: number, y: number, z: number, group: string }[]}
 */
export function selectDropPoints(triangles) {
  const solid = drivableTriangles(triangles).filter((triangle) => areaOf(triangle) >= DROP_POINTS.minTriangleArea);
  const scale = TRACK.metresPerSourceUnit;

  const lap = LAP_WAYPOINTS.map(([x, z], index) => toPoint(`lap ${index}`, nearestTriangle(solid, x * scale, z * scale)));

  // Steepest grade between two neighbouring lap points.
  let steepest = { grade: 0, index: 0 };
  lap.forEach((from, index) => {
    const to = lap[(index + 1) % lap.length];
    const grade = Math.abs(to.y - from.y) / planDistance([from.x, 0, from.z], [to.x, 0, to.z]);
    if (grade > steepest.grade) steepest = { grade, index };
  });
  const steepestFrom = lap[steepest.index];
  const steepestTo = lap[(steepest.index + 1) % lap.length];
  const gradeMiddle = nearestTriangle(solid, (steepestFrom.x + steepestTo.x) / 2, (steepestFrom.z + steepestTo.z) / 2);

  const pitLane = solid.filter((triangle) => triangle.group === COLLISION_GROUP.PIT_LANE);
  const pitCentre = pitLane.reduce((sum, triangle) => sum.map((value, axis) => value + centreOf(triangle)[axis] / pitLane.length), [0, 0, 0]);

  // The lap waypoint nearest the pit lane marks its driving line; the drop point sits on the pit-lane triangle beside it.
  const lapInMetres = LAP_WAYPOINTS.map(([x, z]) => [x * scale, 0, z * scale]);
  const pitLine = lapInMetres.reduce((best, point) => (planDistance(point, pitCentre) < planDistance(best, pitCentre) ? point : best), lapInMetres[0]);

  const special = [
    toPoint(`steepest lap grade (${(steepest.grade * 100).toFixed(0)}%)`, gradeMiddle),
    toPoint('start line', nearestTriangle(solid, TRACK.startLine.source[0] * scale, TRACK.startLine.source[1] * scale)),
    toPoint('hairpin spur', solid.reduce((north, triangle) => (centreOf(triangle)[2] < centreOf(north)[2] ? triangle : north))),
    toPoint('pit lane', nearestTriangle(pitLane, pitCentre[0], pitCentre[2])),
    toPoint('pit-lane driving line', nearestTriangle(pitLane, pitLine[0], pitLine[2])),
  ];

  // Special points go first so they survive the spacing filter.
  const chosen = [];
  for (const point of [...special, ...lap]) {
    if (chosen.every((other) => planDistance([point.x, 0, point.z], [other.x, 0, other.z]) >= DROP_POINTS.minSpacing)) {
      chosen.push(point);
    }
  }
  return chosen;
}
