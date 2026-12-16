import assert from 'node:assert/strict';
import test from 'node:test';
import { AIR, readState, yawOf } from '../src/rl/state.js';

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const DOCUMENTED_KEYS = [
  'simTime', 'position', 'yaw', 'localVelocity', 'yawRate', 'steeringAngle', 'wheelSlip',
  'surfaces', 'flipped', 'isLost', 'wallHit', 'progressM', 'terminated', 'truncated', 'reason',
];

/** A physics stand-in with just the fields readState reads. */
function fakeSim({ rotation = IDENTITY, linvel = { x: 0, y: 0, z: 0 }, angvel = { x: 0, y: 0, z: 0 }, surfaces = ['asphalt', 'grass', null, 'kerb'], impact = null, termination = null, controller = { wheelSteering: i => (i === 0 ? 0.2 : 0.4) } } = {}) {
  return {
    car: {
      body: {
        translation: () => ({ x: 1, y: 2, z: 3 }),
        rotation: () => rotation,
        linvel: () => linvel,
        angvel: () => angvel,
      },
      tyres: [0, 1, 2, 3].map(i => ({ slipRatio: i / 10, slipAngleRad: (i + 1) / 100 })),
      surfaces,
      controller,
    },
    impact,
    termination,
  };
}

const CLOCK = { simTime: 1.5, progressM: 12, terminated: false, truncated: false, reason: null };

test('the state has exactly the documented fields, all plain values', () => {
  const state = readState(fakeSim(), CLOCK);
  assert.deepEqual(Object.keys(state), DOCUMENTED_KEYS);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});

test('position, yaw and velocities are read in metres, radians and metres per second', () => {
  const state = readState(fakeSim({ linvel: { x: 0, y: 0, z: 10 }, angvel: { x: 0, y: -0.7, z: 0 } }), CLOCK);
  assert.deepEqual(state.position, { x: 1, y: 2, z: 3 });
  assert.equal(state.yaw, 0);
  assert.deepEqual(state.localVelocity, { forward: 10, lateral: 0 });
  assert.equal(state.yawRate, -0.7);
  assert.equal(state.simTime, 1.5);
  assert.equal(state.progressM, 12);
});

test('yawOf turns a quaternion about +Y into the heading, with 0 facing +Z', () => {
  for (const yaw of [-2, -0.5, 0, 0.3, 1.2, 3]) {
    const q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    assert.ok(Math.abs(yawOf(q) - yaw) < 1e-12, `yaw ${yaw}`);
  }
});

test('steering is the mean of the two front wheels, positive to the right per the contract', () => {
  const state = readState(fakeSim(), CLOCK);
  // The fake controller reports raw wheel angles 0.2 and 0.4 (positive left), so the contract
  // steering angle (positive right) is the negated mean: -0.3 rad.
  assert.ok(Math.abs(state.steeringAngle + 0.3) < 1e-12, `steering ${state.steeringAngle}`);
  const rightTurn = readState(fakeSim({ controller: { wheelSteering: (i) => (i === 0 ? -0.2 : -0.4) } }), CLOCK);
  assert.ok(Math.abs(rightTurn.steeringAngle - 0.3) < 1e-12, `right steering ${rightTurn.steeringAngle}`);
  assert.equal(state.wheelSlip.length, 4);
  assert.deepEqual(state.wheelSlip[2], { ratio: 0.2, angleRad: 0.03 });
});

test('a wheel with no ground contact reports air', () => {
  const state = readState(fakeSim(), CLOCK);
  assert.deepEqual(state.surfaces, ['asphalt', 'grass', AIR, 'kerb']);
});

test('flipped is set when the car is upside down', () => {
  assert.equal(readState(fakeSim(), CLOCK).flipped, false);
  // A half turn about X puts the body's up vector pointing down.
  assert.equal(readState(fakeSim({ rotation: { x: 1, y: 0, z: 0, w: 0 } }), CLOCK).flipped, true);
});

test('isLost is set only for the off-map termination', () => {
  assert.equal(readState(fakeSim({ termination: 'off-map' }), CLOCK).isLost, true);
  assert.equal(readState(fakeSim({ termination: 'rollover' }), CLOCK).isLost, false);
  assert.equal(readState(fakeSim(), CLOCK).isLost, false);
});

test('wallHit is set for a barrier impact but not for a landing', () => {
  assert.equal(readState(fakeSim({ impact: { type: 'wall' } }), CLOCK).wallHit, true);
  assert.equal(readState(fakeSim({ impact: { type: 'guardrail' } }), CLOCK).wallHit, true);
  assert.equal(readState(fakeSim({ impact: { type: 'landing' } }), CLOCK).wallHit, false);
  assert.equal(readState(fakeSim(), CLOCK).wallHit, false);
});

test('terminated and truncated carry their flags and reason through', () => {
  const state = readState(fakeSim(), { ...CLOCK, truncated: true, reason: 'time-limit' });
  assert.equal(state.truncated, true);
  assert.equal(state.terminated, false);
  assert.equal(state.reason, 'time-limit');
});
