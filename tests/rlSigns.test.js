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
  startS: 390, // Straight after La Source
  idleTicks: 10,
  driveSeconds: 1,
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
  assert.equal(start.localVelocity.forward, 0);
  lap.reset(SIGN_CHECK.startS);
  const project = (state, dt) => lap.update({
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt,
  });
  const idle = env.stepMany({ steering: 0, throttle: 0, brake: 0 }, SIGN_CHECK.idleTicks).state;
  const startProgress = project(idle, 0);
  const driveTicks = Math.round(SIGN_CHECK.driveSeconds / env.timeStepSeconds);
  const { state, ticks, terminated, truncated } = env.stepMany({
    steering: direction,
    throttle: SIGN_CHECK.throttle,
    brake: 0,
  }, driveTicks);
  assert.equal(ticks, driveTicks);
  assert.equal(terminated || truncated, false);
  const progress = project(state, SIGN_CHECK.driveSeconds);
  const observation = builder.build(state, progress, [direction, SIGN_CHECK.throttle]);
  return {
    startYaw: idle.yaw,
    startLateralOffset: startProgress.lateralOffset,
    state,
    progress,
    observation,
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

  // Driver-facing state uses right-positive steering angle, yaw rate and lateral velocity.
  assert.ok(right.state.steeringAngle > 0, `right steeringAngle ${right.state.steeringAngle}`);
  assert.ok(left.state.steeringAngle < 0, `left steeringAngle ${left.state.steeringAngle}`);
  assert.ok(right.state.yawRate > 0, `right yawRate ${right.state.yawRate}`);
  assert.ok(left.state.yawRate < 0, `left yawRate ${left.state.yawRate}`);
  assert.ok(right.state.localVelocity.lateral > 0, `right lateral speed ${right.state.localVelocity.lateral}`);
  assert.ok(left.state.localVelocity.lateral < 0, `left lateral speed ${left.state.localVelocity.lateral}`);
  assert.ok(Math.sin(right.state.yaw - right.startYaw) < 0, 'right turn decreases track-frame yaw');
  assert.ok(Math.sin(left.state.yaw - left.startYaw) > 0, 'left turn increases track-frame yaw');

  // Progress: lateral offset positive left, heading error positive left (right of centreline is negative).
  assert.ok(right.progress.lateralOffset < 0, `right lateralOffset ${right.progress.lateralOffset}`);
  assert.ok(right.progress.lateralOffset < right.startLateralOffset, 'right steering decreases offset on the straight');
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
  assert.ok(right.observation[SIGN_CHECK.yawRateIndex] > 0);
  assert.ok(right.observation[SIGN_CHECK.lateralSpeedIndex] > 0);
  assert.ok(right.observation[SIGN_CHECK.lateralOffsetRatioIndex] < 0);
  assert.ok(right.observation[SIGN_CHECK.headingErrorSinIndex] < 0);
});
