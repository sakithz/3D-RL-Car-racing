import { FAST_TEST } from './testSettings.js';

export const OUTCOME = Object.freeze({
  PASSED: 'passed',
  /** Ended up below the road surface. */
  TUNNELLED: 'tunnelled',
  /** Lost speed in a collision, for example against a step in the road at a seam. */
  STRUCK_STEP: 'struck a step',
  /** Did not cover the distance in the time allowed. */
  DID_NOT_FINISH: 'did not finish',
});

/**
 * Fires a small box at high speed across each join and checks it stays on top of the road.
 *
 * @param {object} R initialised Rapier module
 * @param {object} world from createTrackWorld
 * @param {{ surfaceAt: Function }} surface independent record of the road
 * @param {{ x: number, y: number, z: number, direction: number[] }[]} joins from selectJoins
 * @param {{ ccd: boolean }} options turn continuous collision detection on or off
 */
export function runFastObjectTest(R, world, surface, joins, { ccd }) {
  const total = FAST_TEST.runUp + FAST_TEST.runOut;
  const trials = joins.map((join) => {
    const startX = join.x - join.direction[0] * FAST_TEST.runUp;
    const startZ = join.z - join.direction[1] * FAST_TEST.runUp;
    const ground = surface.surfaceAt(startX, startZ).height;
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(startX, ground + FAST_TEST.boxHalfExtent + 0.01, startZ)
        .setLinvel(join.direction[0] * FAST_TEST.speed, 0, join.direction[1] * FAST_TEST.speed)
        .setCcdEnabled(ccd),
    );
    const half = FAST_TEST.boxHalfExtent;
    world.createCollider(R.ColliderDesc.cuboid(half, half, half).setFriction(0).setRestitution(0), body);
    return { join, body, startX, startZ, outcome: null, lowestClearance: Infinity, stepsOverNothing: 0, slowestSpeed: FAST_TEST.speed };
  });

  const maxSteps = Math.ceil((total / FAST_TEST.speed) * 3 / world.timestep);
  for (let step = 0; step < maxSteps && trials.some((trial) => trial.outcome === null); step++) {
    world.step();
    for (const trial of trials) {
      if (trial.outcome !== null) continue;
      const { x, y, z } = trial.body.translation();
      const road = surface.surfaceAt(x, z);
      const travelled = (x - trial.startX) * trial.join.direction[0] + (z - trial.startZ) * trial.join.direction[1];
      const velocity = trial.body.linvel();
      trial.slowestSpeed = Math.min(trial.slowestSpeed, Math.hypot(velocity.x, velocity.y, velocity.z));
      if (road) trial.lowestClearance = Math.min(trial.lowestClearance, y - road.height);
      else trial.stepsOverNothing++;

      if (road && y - road.height < -FAST_TEST.penetrationTolerance) trial.outcome = OUTCOME.TUNNELLED;
      else if (trial.slowestSpeed < FAST_TEST.struckSpeedFraction * FAST_TEST.speed) trial.outcome = OUTCOME.STRUCK_STEP;
      else if (travelled >= total) trial.outcome = OUTCOME.PASSED;
    }
  }

  return trials.map(({ join, outcome, lowestClearance, stepsOverNothing, slowestSpeed }, index) => ({
    join: index + 1,
    x: join.x,
    z: join.z,
    outcome: outcome ?? OUTCOME.DID_NOT_FINISH,
    lowestClearance,
    slowestSpeed,
    stepsOverNothing,
  }));
}
