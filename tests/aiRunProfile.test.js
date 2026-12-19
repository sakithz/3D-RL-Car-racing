import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS, PROFILES } from '../src/config.js';
import { AI_CONDITIONS, AI_RUN_PROFILE, createAiProfile } from '../src/car/aiProfile.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createStartPlacer } from '../src/rl/startPose.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

await R.init();
const scene = await loadCollisionScene();
const HUMAN_RUN = { lamps: true, damage: true, tyreWear: true, fixedGrip: false, assists: true };

/** Records the weather visuals that createAiProfile asks for. */
function recordingWeather() {
  const calls = [];
  return { calls, setForcedClear(on) { calls.push(on); } };
}

function makeWorld(t) {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  t.after(() => world.free());
  return world;
}

/** The live game's session: lamp posts, the player's rain, and no profile flags (the human defaults). */
function gameSession(t) {
  const world = makeWorld(t);
  const spawn = addSpa(world, scene, { lamps: true });
  const sim = createDrivingPhysics(world, 'porsche', spawn, { ambientC: 12, wetness: 0.7 });
  return { world, spawn, sim };
}

test('the AI run profile is the training profile\'s run rules, with fixed grip, no assists and clear dry conditions', () => {
  assert.deepEqual(AI_RUN_PROFILE, {
    lamps: PROFILES.training.lamps, damage: PROFILES.training.damage,
    tyreWear: PROFILES.training.tyreWear, fixedGrip: PROFILES.training.fixedGrip,
    assists: PROFILES.training.assists,
  });
  assert.deepEqual(AI_CONDITIONS, { ambientC: 20, wetness: 0 });
});

test('AI drive runs under the training profile, and taking over restores the player settings exactly', (t) => {
  const { world, spawn, sim } = gameSession(t);
  const pose = createStartPlacer(world, spawn.groundSurfaces)({ startS: 0, lateralOffset: -3, headingOffset: -0.6 });
  sim.restart(pose);
  sim.car.body.setLinvel({ x: 25 * Math.sin(pose.yaw), y: 0, z: 25 * Math.cos(pose.yaw) }, true);
  for (let i = 0; i < 120 && sim.damage === 0; i++) {
    if (sim.step({ steering: 1, throttle: 1 }) === 'terminated') break;
  }
  assert.ok(sim.damage > 0, 'the player must have damage before AI drive starts');
  const weather = recordingWeather();
  const ai = createAiProfile(sim, weather);
  const playerBefore = sim.snapshot();
  assert.deepEqual(playerBefore.run, HUMAN_RUN);

  ai.enter();
  assert.equal(ai.active, true);
  assert.deepEqual(sim.runProfile, AI_RUN_PROFILE);
  assert.deepEqual(weather.calls, [true]);
  assert.equal(sim.damage, 0, 'AI drive starts with no damage');
  assert.ok(sim.car.tyres.every(tyre => tyre.wheelDamage === 0 && tyre.suspensionDamage === 0), 'and no tyre damage');
  // Rapier keeps the step in single precision, so compare with a tolerance.
  assert.ok(Math.abs(world.timestep - PHYSICS.timeStepSeconds) < 1e-6);
  for (let i = 0; i < 900; i++) sim.step({ steering: 0.3, throttle: 1 });
  assert.equal(sim.damage, 0);
  assert.deepEqual(sim.car.tyres.map(tyre => tyre.wear), [0, 0, 0, 0]);
  assert.deepEqual(sim.snapshot().weather, { ...playerBefore.weather, ...AI_CONDITIONS });
  assert.ok(spawn.lamps.lamps.every(lamp => !lamp.collider.isEnabled()), 'lamp posts are not collidable');

  ai.leave();
  assert.equal(ai.active, false);
  assert.deepEqual(weather.calls, [true, false]);
  assert.deepEqual(sim.snapshot(), playerBefore);
  assert.ok(spawn.lamps.lamps.every(lamp => lamp.collider.isEnabled()));
});

test('switching AI drive on and off twice restores the same player settings each time', (t) => {
  const { sim } = gameSession(t);
  const before = sim.snapshot();
  const ai = createAiProfile(sim, recordingWeather());
  for (let round = 0; round < 2; round++) {
    ai.enter();
    for (let i = 0; i < 300; i++) sim.step({ steering: -0.4, throttle: 0.8 });
    ai.leave();
    assert.deepEqual(sim.snapshot(), before, `round ${round}`);
  }
});

test('Realistic mode runs AI under the player settings, and switching it on mid-run restores them', (t) => {
  const { sim } = gameSession(t);
  const before = sim.snapshot();
  const weather = recordingWeather();
  const ai = createAiProfile(sim, weather);
  ai.enter();
  assert.deepEqual(sim.runProfile, AI_RUN_PROFILE);
  ai.setRealistic(true);
  assert.equal(ai.realistic, true);
  assert.deepEqual(sim.snapshot(), before);
  assert.equal(weather.calls.at(-1), false, 'realistic mode keeps the player weather');
  ai.setRealistic(false);
  assert.deepEqual(sim.runProfile, AI_RUN_PROFILE);
  ai.leave();
  assert.deepEqual(sim.snapshot(), before);
});

test('Realistic mode keeps the player weather and rules for the whole run', (t) => {
  const { sim } = gameSession(t);
  const before = sim.snapshot();
  const ai = createAiProfile(sim, recordingWeather());
  ai.setRealistic(true);
  ai.enter();
  assert.deepEqual(sim.runProfile, HUMAN_RUN);
  assert.deepEqual(sim.snapshot().weather, before.weather);
  ai.leave();
  assert.deepEqual(sim.snapshot(), before);
});

test('run profile flags must be booleans, and lamp posts cannot be switched on in a world without them', (t) => {
  const world = makeWorld(t);
  const sim = createDrivingPhysics(world, 'porsche', addSpa(world, scene, { lamps: false }), {});
  assert.throws(() => sim.setRunProfile({ ...HUMAN_RUN, damage: 'no' }), TypeError);
  assert.throws(() => sim.setRunProfile(HUMAN_RUN), RangeError);
  sim.setRunProfile({ ...HUMAN_RUN, lamps: false });
  assert.equal(sim.runProfile.lamps, false);
});
