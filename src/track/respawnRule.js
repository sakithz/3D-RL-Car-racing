import { SAFETY } from '../config.js';
import { createPlanIndex } from '../../tools/lib/planIndex.js';

/**
 * Off-road safety net. A car is lost when:
 * - it is below the catch-all (its y is under the catch-all's top),
 * - it is resting on the catch-all (the ground under it is the catch-all, not a ground surface), or
 * - it is further than SAFETY.maxRoadDistanceMetres from the road.
 * Being in the air over the road or the grass is not lost.
 *
 * Pure rule: the caller measures the car and passes the numbers in. It is also the only place
 * that decides a respawn; checkpoint code calls respawnIfLost, which uses the tracker's own reset.
 */

/** Top of the invisible catch-all, given the lowest collision vertex (metres). */
export function catchAllTop(lowestY) {
  return lowestY - SAFETY.catchAllDepthMetres;
}

/**
 * @param {{ y: number, floorY: number, onCatchAll: boolean, roadDistance: number }} car
 *   floorY is catchAllTop(lowestY); onCatchAll is true when the ground under the car is the catch-all;
 *   roadDistance is plan metres to the road, Infinity when far away
 * @returns {boolean}
 */
export function isLost({ y, floorY, onCatchAll, roadDistance }) {
  return y < floorY || onCatchAll || roadDistance > SAFETY.maxRoadDistanceMetres;
}

/**
 * Plan distance (m) from a point to the nearest drivable triangle, or Infinity beyond the
 * respawn limit. Built once per track from the road and pit-lane triangles.
 * @param {number[][][]} triangles each triangle is three [x, y, z] points, in metres
 * @returns {(x: number, z: number) => number}
 */
export function createRoadDistance(triangles) {
  const index = createPlanIndex(triangles);
  return (x, z) => index.distanceTo(x, z, SAFETY.maxRoadDistanceMetres);
}

/**
 * Checkpoint code calls this once per physics step. If the car is lost, it is put back at the
 * last checkpoint it passed, using the tracker's own reset, and the reset pose is returned.
 * @param {{ resetToLastCheckpoint: () => { position: number[], heading: number[] } }} tracker from createLapTracker
 * @param {Parameters<typeof isLost>[0]} car
 * @returns {{ position: number[], heading: number[] } | null} the reset pose, or null if the car is fine
 */
export function respawnIfLost(tracker, car) {
  return isLost(car) ? tracker.resetToLastCheckpoint() : null;
}
