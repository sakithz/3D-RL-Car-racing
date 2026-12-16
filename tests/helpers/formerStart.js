/**
 * The physics tests below were written for the road where the start line used to be: a hill, a
 * grass run-off, a lamp post. The start line now sits on the pit straight, so those tests place
 * the car at that same old point of the road (source X/Z 4024, 3370) instead of at the start line.
 */
import { TRACK } from '../../src/config.js';
import { createStartPlacer } from '../../src/rl/startPose.js';
import { loadCentreline } from '../../src/track/centreline.js';
import { addSpa } from '../../src/physics/carSurfaces.js';

/** Source-file X/Z of the old start point. */
export const FORMER_START_SOURCE = Object.freeze([4024, 3370]);

/** Lap distance of the old start point on the current centreline. */
export function formerStartS() {
  const [x, z] = FORMER_START_SOURCE.map((value) => value * TRACK.metresPerSourceUnit);
  let nearest = { squared: Infinity, s: 0 };
  for (const p of loadCentreline().samples) {
    const squared = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (squared < nearest.squared) nearest = { squared, s: p.s };
  }
  return nearest.s;
}

/** The Spa spawn moved onto the road at the old start point, facing along the lap. */
export function addSpaAtFormerStart(world, scene) {
  const spawn = addSpa(world, scene);
  const pose = createStartPlacer(world, spawn.groundSurfaces)({ startS: formerStartS(), lateralOffset: 0, headingOffset: 0 });
  return { ...spawn, ...pose };
}
