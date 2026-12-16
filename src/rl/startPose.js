import R from '@dimforge/rapier3d-compat';
import { ASPHALT } from '../track/collisionGroups.js';
import { pointAt } from '../track/centreline.js';
import { START_PROBE } from './defaults.js';

/**
 * Places a car on the road at a given distance along the lap.
 *
 * The centreline gives the position and heading at startS. lateralOffset moves the car sideways
 * from the centreline (positive is left, the same convention as lapProgress). The height comes
 * from a ray down onto the asphalt, so the car sits on the road surface and not on the centreline's
 * stored height. headingOffset turns the car away from the track heading.
 *
 * @param {object} world the Rapier world holding the track colliders
 * @param {Map<number, string>} groundSurfaces collider handle to surface name, from addSpa
 * @returns {(pose: { startS: number, lateralOffset: number, headingOffset: number }) => { x: number, y: number, z: number, yaw: number }}
 */
export function createStartPlacer(world, groundSurfaces) {
  const onAsphalt = (collider) => groundSurfaces.get(collider.handle) === ASPHALT;
  const down = { x: 0, y: -1, z: 0 };
  return function placeOnRoad({ startS, lateralOffset, headingOffset }) {
    const base = pointAt(startS);
    // Left of the heading. Heading 0 faces +Z, so left is (cos h, -sin h) in (x, z).
    const x = base.x + lateralOffset * Math.cos(base.headingRad);
    const z = base.z - lateralOffset * Math.sin(base.headingRad);
    const ray = new R.Ray({ x, y: base.y + START_PROBE.aboveM, z }, down);
    const hit = world.castRay(ray, START_PROBE.aboveM + START_PROBE.belowM, true, undefined, undefined, undefined, undefined, onAsphalt);
    if (!hit) throw new Error(`No road at ${startS} m along the lap, ${lateralOffset} m from the centreline`);
    return { x, y: base.y + START_PROBE.aboveM - hit.timeOfImpact, z, yaw: base.headingRad + headingOffset };
  };
}
