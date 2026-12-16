import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS, PROFILES } from '../src/config.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createEnv } from '../src/rl/env.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

await R.init();
const scene = await loadCollisionScene();

// Long limits, so that the full 1,000 ticks always run. The defaults would end a stationary car early.
const LONG = Object.freeze({ scene, timeLimitS: 1000, noProgressWindowS: 1000 });
const TICKS = 1000;
const CONTROLS = Object.freeze({ steering: 0.3, throttle: 0.5, brake: 0 });
const START = Object.freeze({ startS: 300, lateralOffset: 0.5, headingOffset: 0.02, speed: 8 });

/** Hash of position, rotation, linear and angular velocity. JSON keeps every float bit. */
const hashOf = (snapshot) => createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');

test('five resets in a row match a fresh world at step 0 and after 1,000 steps', async (t) => {
  const fresh = await createEnv(LONG);
  t.after(() => fresh.dispose());
  fresh.reset(START);
  const freshStart = hashOf(fresh.snapshot());
  assert.equal(fresh.stepMany(CONTROLS, TICKS).ticks, TICKS);
  const freshEnd = hashOf(fresh.snapshot());

  const env = await createEnv(LONG);
  t.after(() => env.dispose());
  for (let k = 1; k <= 5; k++) {
    env.reset(START);
    assert.equal(hashOf(env.snapshot()), freshStart, `reset ${k}: step 0`);
    const run = env.stepMany(CONTROLS, TICKS);
    assert.equal(run.ticks, TICKS, `reset ${k}: ran all ticks`);
    assert.equal(hashOf(env.snapshot()), freshEnd, `reset ${k}: after ${TICKS} steps`);
  }
});

test('a reset after a hard episode matches a fresh world, so nothing carries over', async (t) => {
  const fresh = await createEnv(LONG);
  t.after(() => fresh.dispose());
  fresh.reset(START);
  const freshStart = hashOf(fresh.snapshot());
  fresh.stepMany(CONTROLS, TICKS);
  const freshEnd = hashOf(fresh.snapshot());

  const env = await createEnv(LONG);
  t.after(() => env.dispose());
  // A fast, sliding episode leaves wheel spin, slip, tyre temperature and a turned steering angle behind.
  env.reset({ startS: 1200, speed: 30 });
  env.stepMany({ steering: -1, throttle: 1, brake: 0 }, 600);
  env.reset(START);
  assert.equal(hashOf(env.snapshot()), freshStart, 'step 0');
  env.stepMany(CONTROLS, TICKS);
  assert.equal(hashOf(env.snapshot()), freshEnd, 'after 1,000 steps');
});

test('a restart rebuilds the car but leaves the track colliders and bodies as they were', async (t) => {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PROFILES.training.timeStepSeconds;
  t.after(() => world.free());
  const spawn = addSpa(world, scene, { lamps: false });
  const sim = createDrivingPhysics(world, 'porsche', spawn, { ...PROFILES.training });
  sim.restart(spawn);
  const bodies = world.bodies.len();
  const colliders = world.colliders.len();
  let previous = sim.car;
  for (let k = 0; k < 5; k++) {
    sim.restart(spawn);
    assert.notEqual(sim.car, previous, 'a new car object each restart');
    previous = sim.car;
    assert.equal(world.bodies.len(), bodies, `bodies after restart ${k + 1}`);
    assert.equal(world.colliders.len(), colliders, `colliders after restart ${k + 1}`);
  }
});

test('a restart gives the tyres new state, with no temperature, wear or slip left from the last episode', async (t) => {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PROFILES.human.timeStepSeconds;
  t.after(() => world.free());
  const spawn = addSpa(world, scene);
  const sim = createDrivingPhysics(world, 'porsche', spawn, { ...PROFILES.training, tyreWear: true, damage: true });
  sim.restart(spawn);
  for (let i = 0; i < 600; i++) sim.step({ steering: 0.4, throttle: 1 });
  assert.ok(sim.car.tyres.some(tyre => tyre.wear > 0), 'the old episode left tyre wear behind');
  sim.restart(spawn);
  for (const tyre of sim.car.tyres) {
    assert.equal(tyre.wear, 0);
    assert.equal(tyre.wheelDamage, 0);
    assert.equal(tyre.suspensionDamage, 0);
    assert.equal(tyre.slipRatio, 0);
    assert.equal(tyre.slipAngleRad, 0);
  }
  assert.equal(sim.damage, 0);
});
