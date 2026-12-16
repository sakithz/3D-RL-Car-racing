import assert from 'node:assert/strict';
import test from 'node:test';
import { PHYSICS } from '../src/config.js';
import { createEnv } from '../src/rl/env.js';
import { lapLength, loadCentreline, pointAt } from '../src/track/centreline.js';
import { createLapProgress } from '../src/track/lapProgress.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const scene = await loadCollisionScene();
const dt = PHYSICS.timeStepSeconds;
const ENV = Object.freeze({ scene, timeLimitS: 1000, noProgressWindowS: 1000 });
/** The car settles onto its suspension after it is placed, drifting a few centimetres. */
const POSITION_TOLERANCE_M = 0.2;

async function makeEnv(t) {
  const env = await createEnv(ENV);
  t.after(() => env.dispose());
  return env;
}

test('reset puts the car on the road at each distance along the lap, on the centreline', async (t) => {
  const env = await makeEnv(t);
  for (const startS of [0, 1000, 3000.5, lapLength - 5, lapLength + 100]) {
    const s = env.reset({ startS });
    const c = pointAt(startS);
    const where = `startS ${startS}`;
    assert.ok(Math.abs(s.position.x - c.x) < POSITION_TOLERANCE_M, `x, ${where}`);
    assert.ok(Math.abs(s.position.z - c.z) < POSITION_TOLERANCE_M, `z, ${where}`);
    assert.ok(Math.abs(s.position.y - c.y) < 2, `height on the road, ${where}`);
    assert.ok(s.surfaces.every(surface => surface === 'asphalt'), `on asphalt, ${where}: ${s.surfaces}`);
    assert.equal(s.isLost, false, where);
  }
});

test('the start at distance startS is at that point of the lap, as the lap progress module measures it', async (t) => {
  const env = await makeEnv(t);
  for (const startS of [700, 2500]) {
    const s = env.reset({ startS });
    const progress = createLapProgress(loadCentreline());
    progress.reset(startS);
    const measured = progress.update({ x: s.position.x, z: s.position.z, headingRad: s.yaw, speed: 0, dt });
    assert.ok(Math.abs(measured.s - startS) < 0.5, `s ${measured.s} for startS ${startS}`);
    assert.ok(Math.abs(measured.headingError) < 0.01, `heading error ${measured.headingError}`);
  }
});

test('lateralOffset moves the car sideways from the centreline, positive to the left', async (t) => {
  const env = await makeEnv(t);
  for (const lateralOffset of [-2, 2]) {
    const s = env.reset({ startS: 1000, lateralOffset });
    const progress = createLapProgress(loadCentreline());
    progress.reset(1000);
    const measured = progress.update({ x: s.position.x, z: s.position.z, headingRad: s.yaw, speed: 0, dt });
    assert.ok(Math.abs(measured.lateralOffset - lateralOffset) < 0.1, `lateral ${measured.lateralOffset} for ${lateralOffset}`);
    assert.ok(s.surfaces.every(surface => surface === 'asphalt'), `on asphalt at ${lateralOffset}: ${s.surfaces}`);
  }
});

test('headingOffset turns the car away from the track heading by that amount', async (t) => {
  const env = await makeEnv(t);
  const straight = env.reset({ startS: 1000 });
  const turned = env.reset({ startS: 1000, headingOffset: 0.2 });
  // Settling on the suspension moves the chassis yaw by about a milliradian, so allow 0.01 rad.
  assert.ok(Math.abs(turned.yaw - straight.yaw - 0.2) < 0.01, `turned ${turned.yaw} straight ${straight.yaw}`);
});

test('a start where there is no road is refused, and the car is not moved', async (t) => {
  const env = await makeEnv(t);
  const before = env.reset({ startS: 1000 });
  assert.throws(() => env.reset({ startS: 1000, lateralOffset: 500 }), /No road/);
  assert.deepEqual(env.state().position, before.position);
});
