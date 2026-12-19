/**
 * Slow lifecycle stress test for the training-profile Rapier world.
 *
 * Normal CI skips it. Run with the flag:
 *   RL_STRESS=1 node --test tests/rlWorldStress.test.js
 * Iterations can only be raised from the minimum of 2,000:
 *   RL_STRESS=1 RL_STRESS_ITERATIONS=5000 node --test tests/rlWorldStress.test.js
 *
 * Two independent paths are exercised with the training profile:
 * 1. A fresh Rapier world, Spa colliders, the car and 200 physics ticks, then world.free().
 * 2. One training contract environment reset and stepped through 50 decisions (200 ticks)
 *    repeatedly, then disposed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS, PROFILES } from '../src/config.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createContractEnv } from '../src/rl/contractEnv.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const STRESS = process.env.RL_STRESS === '1' || process.argv.includes('--stress');
const MIN_ITERATIONS = 2000;
const requested = Number(process.env.RL_STRESS_ITERATIONS ?? MIN_ITERATIONS);
const ITERATIONS = Number.isInteger(requested) && requested >= MIN_ITERATIONS ? requested : MIN_ITERATIONS;
const SKIP = STRESS ? false : 'slow stress test; run with RL_STRESS=1';
const TICKS = 200;
const DECISIONS = TICKS / 4;

function failure(label, iteration, stage, error) {
  const detail = error?.stack ?? String(error);
  return new Error(`${label} failed at iteration ${iteration} during ${stage}: ${detail}`, { cause: error });
}

function report(label, iteration, start) {
  if (iteration % 250 === 0 || iteration === ITERATIONS) {
    const elapsed = ((performance.now() - start) / 1000).toFixed(1);
    console.log(`${label}: ${iteration}/${ITERATIONS} iterations (${elapsed}s)`);
  }
}

test('training profile: create world, 200 ticks and free, 2,000+ times', { skip: SKIP }, async () => {
  await R.init();
  const scene = await loadCollisionScene();
  const start = performance.now();
  for (let i = 0; i < ITERATIONS; i++) {
    let world;
    try {
      world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
      world.timestep = PROFILES.training.timeStepSeconds;
      const spawn = addSpa(world, scene, { lamps: PROFILES.training.lamps });
      const sim = createDrivingPhysics(world, 'porsche', spawn, { ...PROFILES.training });
      for (let tick = 0; tick < TICKS; tick++) {
        const steering = (((i + tick) % 7) - 3) * 0.05;
        const outcome = sim.step({ steering, throttle: 0.5, brake: 0 });
        assert.notEqual(outcome, 'terminated', `world ${i + 1} ended after ${tick} ticks`);
      }
      assert.ok(Number.isFinite(sim.car.body.translation().x), `world ${i + 1} has a non-finite position`);
    } catch (error) {
      throw failure('world lifecycle', i + 1, 'create/step', error);
    }
    try {
      world.free();
    } catch (error) {
      throw failure('world lifecycle', i + 1, 'world.free()', error);
    }
    report('world lifecycle', i + 1, start);
  }
});

test('training profile: reset and step the contract environment, 2,000+ times', { skip: SKIP }, async () => {
  const scene = await loadCollisionScene();
  const start = performance.now();
  const env = await createContractEnv({
    scene,
    car: 'porsche',
    seed: 42,
    timeLimitS: 120,
    noProgressWindowS: 120,
    noProgressMetres: 1,
    segmentEndS: null,
  });
  try {
    for (let i = 0; i < ITERATIONS; i++) {
      try {
        env.reset({ startS: 1108 + (i % 200), lateralOffset: 0, headingOffset: 0, speed: 20 }, 42 + i);
        for (let decision = 0; decision < DECISIONS; decision++) {
          const result = env.step([0, 0.5]);
          assert.equal(result.terminated, false, `reset ${i + 1} terminated on decision ${decision + 1}`);
          assert.equal(result.truncated, false, `reset ${i + 1} truncated on decision ${decision + 1}`);
        }
      } catch (error) {
        throw failure('env reset', i + 1, 'reset/step', error);
      }
      report('env reset', i + 1, start);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('env reset failed')) throw error;
    throw failure('env reset', ITERATIONS, 'dispose', error);
  }
  try {
    env.dispose();
  } catch (error) {
    throw failure('env reset', ITERATIONS, 'env.dispose()', error);
  }
});
