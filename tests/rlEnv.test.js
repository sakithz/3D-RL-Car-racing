import assert from 'node:assert/strict';
import test from 'node:test';
import { PHYSICS } from '../src/config.js';
import { createEnv } from '../src/rl/env.js';
import { ENV_DEFAULTS } from '../src/rl/defaults.js';
import { TRUNCATION_REASON } from '../src/rl/truncation.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const scene = await loadCollisionScene();
const dt = PHYSICS.timeStepSeconds;
const IDLE = Object.freeze({ steering: 0, throttle: 0, brake: 0 });
const DRIVE = Object.freeze({ steering: 0, throttle: 0.5, brake: 0 });
const SPEED_TOLERANCE_MS = 1e-5;

async function makeEnv(t, config = {}) {
  const env = await createEnv({ scene, ...config });
  t.after(() => env.dispose());
  return env;
}

test('createEnv needs a scene and a known profile and progress source', async () => {
  await assert.rejects(createEnv({}), TypeError);
  await assert.rejects(createEnv({ scene, profile: 'arcade' }), RangeError);
  await assert.rejects(createEnv({ scene, progress: 'laps' }), RangeError);
});

test('the environment runs the training profile and reports its timestep', async (t) => {
  const env = await makeEnv(t);
  assert.equal(env.profile, 'training');
  assert.equal(env.timeStepSeconds, dt);
});

test('step advances exactly one physics tick and returns the state', async (t) => {
  const env = await makeEnv(t);
  const first = env.reset({});
  assert.equal(first.simTime, 0);
  const next = env.step(DRIVE);
  assert.equal(next.simTime, dt);
  assert.equal(env.state().simTime, dt);
  assert.equal(env.step(DRIVE).simTime, 2 * dt);
});

test('stepMany returns the last state, the number of ticks run and whether anything ended', async (t) => {
  const env = await makeEnv(t, { timeLimitS: 1000, noProgressWindowS: 1000 });
  env.reset({});
  const run = env.stepMany(DRIVE, 60);
  assert.equal(run.ticks, 60);
  assert.equal(run.terminated, false);
  assert.equal(run.truncated, false);
  assert.ok(Math.abs(run.state.simTime - 1) < 1e-9);
  const none = env.stepMany(DRIVE, 0);
  assert.equal(none.ticks, 0);
  assert.equal(none.state.simTime, run.state.simTime);
  assert.throws(() => env.stepMany(DRIVE, 1.5), RangeError);
});

test('a stationary car is truncated for no progress after 5 s, and stepMany stops there', async (t) => {
  const env = await makeEnv(t);
  env.reset({});
  const run = env.stepMany(IDLE, 10000);
  const window = Math.round(ENV_DEFAULTS.noProgressWindowS / dt);
  assert.equal(run.ticks, window);
  assert.equal(run.truncated, true);
  assert.equal(run.terminated, false);
  assert.equal(run.state.reason, TRUNCATION_REASON.noProgress);
  assert.equal(run.state.truncated, true);
});

test('the time limit truncates the episode at its limit', async (t) => {
  const env = await makeEnv(t, { timeLimitS: 2, noProgressWindowS: 1000 });
  env.reset({});
  const run = env.stepMany(IDLE, 10000);
  assert.equal(run.ticks, Math.round(2 / dt));
  assert.equal(run.state.reason, TRUNCATION_REASON.timeLimit);
  assert.ok(Math.abs(run.state.simTime - 2) < 1e-9);
});

test('after an episode ends, step throws until reset is called', async (t) => {
  const env = await makeEnv(t, { timeLimitS: 0.1, noProgressWindowS: 1000 });
  env.reset({});
  while (!env.step(IDLE).truncated) { /* run to the time limit */ }
  assert.throws(() => env.step(DRIVE), /Call reset/);
  env.reset({});
  assert.equal(env.step(DRIVE).truncated, false);
});

test('controls outside their ranges are rejected', async (t) => {
  const env = await makeEnv(t);
  env.reset({});
  assert.throws(() => env.step({ steering: 1.5 }), RangeError);
  assert.throws(() => env.step({ throttle: -2 }), RangeError);
  assert.throws(() => env.step({ brake: -0.1 }), RangeError);
  assert.throws(() => env.step({ throttle: Number.NaN }), RangeError);
});

test('reset options are checked, and a bad one leaves the car where it was', async (t) => {
  const env = await makeEnv(t);
  const before = env.reset({ startS: 100 });
  assert.throws(() => env.reset({ startS: Number.NaN }), RangeError);
  assert.throws(() => env.reset({ speed: Infinity }), RangeError);
  assert.deepEqual(env.state().position, before.position);
});

test('reset places the car at the speed asked for, along its heading', async (t) => {
  const env = await makeEnv(t);
  const s = env.reset({ startS: 500, speed: 20 });
  assert.ok(Math.abs(s.localVelocity.forward - 20) < SPEED_TOLERANCE_MS, `forward ${s.localVelocity.forward}`);
  // Rapier keeps single-precision floats, so the sideways residue is about 1e-7 m/s, not zero.
  assert.ok(Math.abs(s.localVelocity.lateral) < SPEED_TOLERANCE_MS, `lateral ${s.localVelocity.lateral}`);
  assert.equal(s.yawRate, 0);
  assert.ok(s.surfaces.every(surface => surface === 'asphalt'), s.surfaces.join('/'));
  assert.equal(s.isLost, false);
  assert.equal(s.flipped, false);
  assert.equal(s.wallHit, false);
});

test('the state is a plain object: JSON round-trips it unchanged', async (t) => {
  const env = await makeEnv(t);
  env.reset({ startS: 200, speed: 5 });
  const state = env.stepMany(DRIVE, 30).state;
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});

test('snapshot gives the raw position, rotation and velocities as numbers', async (t) => {
  const env = await makeEnv(t);
  env.reset({ startS: 200, speed: 5 });
  const snap = env.snapshot();
  for (const group of ['position', 'rotation', 'linearVelocity', 'angularVelocity']) {
    assert.ok(Object.values(snap[group]).every(Number.isFinite), group);
  }
  assert.ok(Math.abs(snap.rotation.x ** 2 + snap.rotation.y ** 2 + snap.rotation.z ** 2 + snap.rotation.w ** 2 - 1) < 1e-6);
});

test('a hard turn into a barrier reports wallHit', async (t) => {
  const env = await makeEnv(t);
  env.reset({ startS: 0, lateralOffset: -3, headingOffset: -0.6, speed: 25 });
  let hit = false;
  for (let i = 0; i < 60 && !hit; i++) hit = env.step({ steering: 1, throttle: 1, brake: 0 }).wallHit;
  assert.equal(hit, true);
});

test('the distance progress source counts distance travelled', async (t) => {
  const env = await makeEnv(t, { progress: 'distance', timeLimitS: 1000, noProgressWindowS: 1000 });
  const start = env.reset({ startS: 0, speed: 10 });
  const run = env.stepMany(DRIVE, 120);
  assert.equal(start.progressM, 0);
  assert.ok(run.state.progressM > 5, `progress ${run.state.progressM}`);
});

test('dispose frees the world, and the environment cannot be used after it', async () => {
  const env = await createEnv({ scene });
  env.dispose();
  env.dispose();
  assert.throws(() => env.reset({}), /disposed/);
  assert.throws(() => env.snapshot(), /disposed/);
});
