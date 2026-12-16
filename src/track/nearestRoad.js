import { TRACK } from '../config.js';
import { LAP_WAYPOINTS } from '../../tools/lib/lapWaypoints.js';
import { createPlanIndex } from '../../tools/lib/planIndex.js';
import { createCentreline, projectOntoCentreline } from './checkpoints.js';

const SEARCH_METRES = 400;
/** How far from the edge of the asphalt the car is put, where the road is wide enough. */
const EDGE_CLEARANCE_METRES = 2.5;
const STEP_METRES = 0.5;
const MAX_WIDTH_METRES = 16;
const MAX_SIGHT_METRES = 40;

function closestOnTriangleEdges(triangle, x, z) {
  let best = null;
  for (let i = 0; i < 3; i++) {
    const p = triangle[i];
    const q = triangle[(i + 1) % 3];
    const dx = q[0] - p[0];
    const dz = q[2] - p[2];
    const squared = dx * dx + dz * dz;
    const t = squared ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[2]) * dz) / squared)) : 0;
    const point = { x: p[0] + t * dx, z: p[2] + t * dz };
    point.distance = Math.hypot(point.x - x, point.z - z);
    if (!best || point.distance < best.distance) best = point;
  }
  return best;
}

/**
 * Finds where to put a car that asked to be relocated: on the asphalt nearest to it, clear of the
 * edge, facing along the road in the direction of the lap.
 * @param {number[][][]} triangles asphalt triangles, each three [x, y, z] points in metres
 * @returns {(x: number, z: number) => { x: number, y: number, z: number, yaw: number } | null}
 */
export function createNearestRoad(triangles) {
  const index = createPlanIndex(triangles);
  const centreline = createCentreline(
    LAP_WAYPOINTS.map(([x, z]) => [x * TRACK.metresPerSourceUnit, z * TRACK.metresPerSourceUnit]),
  );
  const onRoad = (x, z) => index.coveringAt(x, z).length > 0;

  /** Metres of unbroken asphalt from (x, z) in the unit direction (dx, dz). */
  function run(x, z, dx, dz, limit) {
    let length = 0;
    while (length < limit && onRoad(x + dx * (length + STEP_METRES), z + dz * (length + STEP_METRES))) length += STEP_METRES;
    return length;
  }

  function nearestPoint(x, z) {
    if (onRoad(x, z)) return { x, z };
    let best = null;
    let owner = null;
    for (const triangle of triangles) {
      const point = closestOnTriangleEdges(triangle, x, z);
      if (!best || point.distance < best.distance) [best, owner] = [point, triangle];
    }
    if (!best || best.distance > SEARCH_METRES) return null;
    // Step just inside the triangle, so the point is unambiguously on it.
    const cx = (owner[0][0] + owner[1][0] + owner[2][0]) / 3;
    const cz = (owner[0][2] + owner[1][2] + owner[2][2]) / 3;
    const inward = Math.min(1, 0.05 / (Math.hypot(cx - best.x, cz - best.z) || 1));
    return { x: best.x + (cx - best.x) * inward, z: best.z + (cz - best.z) * inward };
  }

  /** The direction within 60° of the lap direction with the most asphalt ahead and behind. */
  function headingAt(x, z) {
    const { tangent } = projectOntoCentreline(centreline, [x, z]);
    const lapYaw = Math.atan2(tangent[0], tangent[1]);
    let best = { yaw: lapYaw, score: -1 };
    for (let degrees = 0; degrees <= 60; degrees += 5) {
      for (const sign of degrees ? [-1, 1] : [1]) {
        const yaw = lapYaw + (sign * degrees * Math.PI) / 180;
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        const score = run(x, z, dx, dz, MAX_SIGHT_METRES) + run(x, z, -dx, -dz, MAX_SIGHT_METRES);
        if (score > best.score) best = { yaw, score };
      }
    }
    return best.yaw;
  }

  return (x, z) => {
    let point = nearestPoint(x, z);
    if (!point) return null;
    if (point.x !== x || point.z !== z) {
      // Came from off the road: carry on inward so the whole car is on the asphalt.
      const length = Math.hypot(point.x - x, point.z - z);
      const dx = (point.x - x) / length;
      const dz = (point.z - z) / length;
      const inset = Math.min(EDGE_CLEARANCE_METRES, run(point.x, point.z, dx, dz, MAX_WIDTH_METRES) / 2);
      point = { x: point.x + dx * inset, z: point.z + dz * inset };
    }
    const yaw = headingAt(point.x, point.z);
    const sideX = Math.cos(yaw);
    const sideZ = -Math.sin(yaw);
    const left = run(point.x, point.z, sideX, sideZ, MAX_WIDTH_METRES);
    const right = run(point.x, point.z, -sideX, -sideZ, MAX_WIDTH_METRES);
    const clearance = Math.min(EDGE_CLEARANCE_METRES, (left + right) / 2);
    let shift = 0;
    if (left < clearance) shift = left - clearance;
    else if (right < clearance) shift = clearance - right;
    point = { x: point.x + sideX * shift, z: point.z + sideZ * shift };
    const covering = index.coveringAt(point.x, point.z);
    if (!covering.length) return null;
    const y = Math.max(...covering.map((triangle) => index.heightOn(triangle, point.x, point.z)));
    return { x: point.x, y, z: point.z, yaw };
  };
}
