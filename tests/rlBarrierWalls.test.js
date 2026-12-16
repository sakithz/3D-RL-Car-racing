import assert from 'node:assert/strict';
import test from 'node:test';
import { createEnv } from '../src/rl/env.js';
import { TERMINATION_REASON, createTermination } from '../src/rl/termination.js';
import { halfWidthsAt, loadCentreline } from '../src/track/centreline.js';
import { createLapProgress } from '../src/track/lapProgress.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const scene = await loadCollisionScene();

/**
 * Pose aimed at the invisible edge barrier at the left road edge, 635.5 m along the lap (5516 m
 * on the centreline before the start line moved to the pit straight)
 * (barrier midpoint about x = 834.5, z = -560.4, outward +X). The car reaches it while all
 * four wheels are still on asphalt, so the contract termination is wall-hit, not left-road.
 */
const BARRIER_CHECK = Object.freeze({
  startS: 635.5,
  lateralOffset: 3,
  headingOffset: 0.35,
  speed: 8,
  throttle: 0.5,
  maxTicks: 60,
  timeLimitS: 1000,
  noProgressWindowS: 1000,
});

test('driving into an invisible edge barrier reports wallHit and wall-hit termination', async (t) => {
  const env = await createEnv({
    scene,
    timeLimitS: BARRIER_CHECK.timeLimitS,
    noProgressWindowS: BARRIER_CHECK.noProgressWindowS,
  });
  t.after(() => env.dispose());
  const lap = createLapProgress(loadCentreline());
  const termination = createTermination({ track: { halfWidthsAt } });

  let state = env.reset({
    startS: BARRIER_CHECK.startS,
    lateralOffset: BARRIER_CHECK.lateralOffset,
    headingOffset: BARRIER_CHECK.headingOffset,
    speed: BARRIER_CHECK.speed,
  });
  lap.reset(BARRIER_CHECK.startS);
  let progress = lap.update({
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt: 0,
  });
  termination.reset();
  termination.update(state, progress, 0);

  let wallHit = false;
  let reason = null;
  for (let tick = 0; tick < BARRIER_CHECK.maxTicks && reason === null; tick++) {
    state = env.step({ steering: 0, throttle: BARRIER_CHECK.throttle, brake: 0 });
    progress = lap.update({
      x: state.position.x,
      z: state.position.z,
      headingRad: state.yaw,
      speed: state.localVelocity.forward,
      dt: env.timeStepSeconds,
    });
    if (state.wallHit) wallHit = true;
    reason = termination.update(state, progress, env.timeStepSeconds);
  }

  assert.equal(wallHit, true, 'impact with the invisible edge barrier must set wallHit');
  assert.equal(reason, TERMINATION_REASON.wallHit);
  assert.equal(reason, 'wall-hit');
  // The barrier is an actual wall, so the impact is not ignored like a landing.
  assert.ok(state.surfaces.every((surface) => surface === 'asphalt'), `surfaces ${state.surfaces}`);
});
