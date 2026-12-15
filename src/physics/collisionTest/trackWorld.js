import { PHYSICS } from '../../config.js';
import { addSpa } from '../carSurfaces.js';

/**
 * A Rapier world holding the track. The colliders come from the existing
 * loader, addSpa in src/physics/carSurfaces.js; this only adds gravity and the step.
 *
 * @param {object} R the initialised Rapier module
 * @param {import('three').Object3D} scene the loaded track-collision.glb
 * @param {{ timeStepSeconds?: number }} [options]
 */
export function createTrackWorld(R, scene, { timeStepSeconds = PHYSICS.timeStepSeconds } = {}) {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = timeStepSeconds;
  addSpa(world, scene);
  return world;
}
