import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTION_MAPPER_CONFIG, createActionMapper } from '../src/rl/actionMapper.js';
import { createEnv } from '../src/rl/env.js';
import { OBSERVATION_CONFIG, createObsBuilder } from '../src/rl/obsBuilder.js';
import { curvatureAt, halfWidthsAt, loadCentreline } from '../src/track/centreline.js';
import { createLapProgress } from '../src/track/lapProgress.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const scene = await loadCollisionScene();

/** Parameters for the end-to-end full-steering sign check. All distances, seconds and radians. */
const SIGN_CHECK = Object.freeze({
  startS: 300,
  idleTicks: 10,
  driveTicks: 50,
  throttle: 1,
  rightSteer: 1,
  leftSteer: -1,
  timeLimitS: 1000,
  noProgressWindowS: 1000,
  // Observation indices from docs/rl-contract.md, named so the assertions are readable.
  lateralSpeedIndex: 1,
  yawRateIndex: 2,
  steeringAngleIndex: 3,
  lateralOffsetRatioIndex: 6,
  headingErrorSinIndex: 7,
});

/** Fields read from one full-steer run, in contract signs. */
function measureSteer(env, lap, builder, direction) {
  const start = env.reset({ startS: SIGN_CHECK.startS, speed: 0 });
  lap.reset(SIGN_CHECK.startS);
  lap.update({
    x: start.position.x,
    z: start.position.z,
    headingRad: start.yaw,
    speed: start.localVelocity.forward,
    dt: 0,
  });
  env.stepMany({ steering: 0, throttle: 0, brake: 0 }, SIGN_CHECK.idleTicks);
  const run = env.stepMany({ steering: direction, throttle: SIGN_CHECK.throttle, brake: 0 }, SIGN_CHECK.driveTicks);
  const state = run.state;
  const progress = lap.update({
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt: env.timeStepSeconds,
  });
  const observation = builder.build(state, progress, [direction, SIGN_CHECK.throttle]);
  return {
    startYaw: start.yaw,
    state,
    progress,
    observation,
    ended: run.terminated || run.truncated,
  };
}

test('contract steering action is positive right and maps to positive-right physics steering', () => {
  const right = createActionMapper();
  let controls = null;
  for (let i = 0; i < 4; i++) controls = right.map([SIGN_CHECK.rightSteer, 1]);
  assert.equal(controls.steering, ACTION_MAPPER_CONFIG.steerMax);
  assert.ok(controls.steering > 0, 'right steering action must stay positive');
  assert.ok(controls.throttle > 0 && controls.brake === 0);

  const left = createActionMapper();
  for (let i = 0; i < 4; i++) controls = left.map([SIGN_CHECK.leftSteer, 1]);
  assert.equal(controls.steering, ACTION_MAPPER_CONFIG.steerMin);
  assert.ok(controls.steering < 0, 'left steering action must be negative');
});

test('full steering right and left obey the contract signs in state, progress and observation', async (t) => {
  const env = await createEnv({
    scene,
    timeLimitS: SIGN_CHECK.timeLimitS,
    noProgressWindowS: SIGN_CHECK.noProgressWindowS,
  });
  t.after(() => env.dispose());
  const lap = createLapProgress(loadCentreline());
  const builder = createObsBuilder({ curvatureAt, halfWidthsAt }, OBSERVATION_CONFIG);

  const right = measureSteer(env, lap, builder, SIGN_CHECK.rightSteer);
  const left = measureSteer(env, lap, builder, SIGN_CHECK.leftSteer);

  assert.equal(right.ended, false);
  assert.equal(left.ended, false);

  // State: steering angle positive right, while yaw/yawRate/lateral are positive left (right is negative).
  assert.ok(right.state.steeringAngle > 0, `right steeringAngle ${right.state.steeringAngle}`);
  assert.ok(left.state.steeringAngle < 0, `left steeringAngle ${left.state.steeringAngle}`);
  assert.ok(right.state.yawRate < 0, `right yawRate ${right.state.yawRate}`);
  assert.ok(left.state.yawRate > 0, `left yawRate ${left.state.yawRate}`);
  assert.ok(right.state.localVelocity.lateral < 0, `right lateral speed ${right.state.localVelocity.lateral}`);
  assert.ok(left.state.localVelocity.lateral > 0, `left lateral speed ${left.state.localVelocity.lateral}`);
  assert.ok(right.state.yaw < right.startYaw, 'right turn decreases yaw');
  assert.ok(left.state.yaw > left.startYaw, 'left turn increases yaw');

  // Progress: lateral offset positive left, heading error positive left (right of centreline is negative).
  assert.ok(right.progress.lateralOffset < 0, `right lateralOffset ${right.progress.lateralOffset}`);
  assert.ok(left.progress.lateralOffset > 0, `left lateralOffset ${left.progress.lateralOffset}`);
  assert.ok(right.progress.headingError < 0, `right headingError ${right.progress.headingError}`);
  assert.ok(left.progress.headingError > 0, `left headingError ${left.progress.headingError}`);

  // Observation: each contract element keeps those same signs (no hidden flips in obsBuilder).
  for (const [name, run] of [['right', right], ['left', left]]) {
    const { state, progress, observation } = run;
    const same = (index, value, label) => {
      assert.equal(Math.sign(observation[index]), Math.sign(value), `${name} obs ${label}: ${observation[index]} vs ${value}`);
    };
    same(SIGN_CHECK.lateralSpeedIndex, state.localVelocity.lateral, 'lateralSpeed');
    same(SIGN_CHECK.yawRateIndex, state.yawRate, 'yawRate');
    same(SIGN_CHECK.steeringAngleIndex, state.steeringAngle, 'steeringAngle');
    same(SIGN_CHECK.lateralOffsetRatioIndex, progress.lateralOffset, 'lateralOffsetRatio');
    same(SIGN_CHECK.headingErrorSinIndex, Math.sin(progress.headingError), 'headingErrorSin');
  }
  assert.ok(right.observation[SIGN_CHECK.steeringAngleIndex] > 0);
  assert.ok(right.observation[SIGN_CHECK.yawRateIndex] < 0);
  assert.ok(right.observation[SIGN_CHECK.lateralSpeedIndex] < 0);
  assert.ok(right.observation[SIGN_CHECK.lateralOffsetRatioIndex] < 0);
  assert.ok(right.observation[SIGN_CHECK.headingErrorSinIndex] < 0);
});
