import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { AI_RUN_PROFILE } from '../src/car/aiProfile.js';
import { DRIVING_ASSISTS, PHYSICS, SAFETY } from '../src/config.js';
import { addPlane } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createVehicle } from '../src/physics/vehicle.js';

await R.init();

function makeWorld(t) {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  t.after(() => world.free());
  return world;
}

function setup(t, options = {}) {
  const world = makeWorld(t);
  const spawn = addPlane(world);
  return { world, spawn, sim: createDrivingPhysics(world, 'porsche', spawn, options) };
}

test('without assists the car is not parked or auto-braked on pedal release', (t) => {
  const { sim } = setup(t, { ...AI_RUN_PROFILE });
  assert.equal(sim.step({}), 'advanced', 'a coasting car is not held parked');
  for (let i = 0; i < 60; i++) assert.equal(sim.step({ throttle: 1 }), 'advanced');
  const speed = Math.abs(sim.car.body.linvel().z);
  assert.ok(speed > 1, `car moved: ${speed}`);
  for (let i = 0; i < 30; i++) assert.equal(sim.step({}), 'advanced');
  assert.equal(sim.autoBrakeCount, 0, 'no automatic braking without assists');
  assert.ok(Math.abs(sim.car.body.linvel().z) > speed * 0.8, 'car coasts instead of braking');
});

test('with assists automatic braking is applied and counted on pedal release', (t) => {
  const { sim } = setup(t, { training: false, assists: true });
  assert.equal(sim.step({}), 'parked', 'a stationary car is held parked');
  for (let i = 0; i < 60; i++) assert.equal(sim.step({ throttle: 1 }), 'advanced');
  assert.ok(Math.abs(sim.car.body.linvel().z) > 1);
  assert.equal(sim.step({}), 'advanced');
  assert.equal(sim.autoBrakeCount, 1);
  assert.ok(sim.car.controller.wheelBrake(0) > 0, 'brakes are applied when pedals are released');
  assert.equal(sim.step({ brake: 0.5 }), 'advanced');
  assert.equal(sim.autoBrakeCount, 1, 'manual braking is not counted as an automatic intervention');
  for (let i = 0; i < 5; i++) sim.step({ brake: 0 });
  assert.equal(sim.autoBrakeCount, 6);
});

test('without assists steering follows the fixed training handling instead of live assists', (t) => {
  function trace(options) {
    const world = makeWorld(t);
    const car = createVehicle(world, 'porsche', addPlane(world), options);
    const samples = [];
    for (const [steering, speed] of [[0.5, 0], [1, 30], [-1, 30], [0, 20]]) {
      for (let i = 0; i < 30; i++) {
        car.updateSteering(steering, speed);
        samples.push(car.controller.wheelSteering(0));
      }
    }
    return samples;
  }
  const training = trace({ training: true });
  const noAssists = trace({ training: false, assists: false });
  const assisted = trace({ training: false, assists: true });
  assert.deepEqual(noAssists, training);
  assert.notDeepEqual(assisted, noAssists);
});

test('the assists flag also sets angular damping and can be switched live', (t) => {
  const { sim, spawn } = setup(t, { training: false, assists: true });
  assert.ok(Math.abs(sim.car.body.angularDamping() - DRIVING_ASSISTS.angularDamping) < 1e-5);
  sim.setRunProfile({ ...sim.runProfile, assists: false });
  assert.ok(Math.abs(sim.car.body.angularDamping()) < 1e-6);
  assert.equal(sim.step({}), 'advanced', 'parking interlock is off after switching assists off');
  sim.setRunProfile({ ...sim.runProfile, assists: true });
  assert.ok(Math.abs(sim.car.body.angularDamping() - DRIVING_ASSISTS.angularDamping) < 1e-5);
  sim.restart(spawn);
  assert.equal(sim.step({}), 'parked', 'parking interlock returns with assists');
});

test('without assists a rollover terminates while an off-map car still respawns as a counted failure', (t) => {
  const noAssists = setup(t, { ...AI_RUN_PROFILE });
  noAssists.sim.car.body.setTranslation({ x: 0, y: 4, z: 0 }, true);
  noAssists.sim.car.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
  assert.equal(noAssists.sim.step({ throttle: 1 }), 'terminated');
  assert.equal(noAssists.sim.termination, 'rollover');
  assert.equal(noAssists.sim.recoveryCount, 0);
  assert.equal(noAssists.sim.lostRespawnCount, 0);

  const assisted = setup(t, { training: false, assists: true });
  assisted.sim.car.body.setTranslation({ x: 0, y: 4, z: 0 }, true);
  assisted.sim.car.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
  assert.equal(assisted.sim.step({ throttle: 1 }), 'recovered');
  assert.equal(assisted.sim.termination, null);
  assert.equal(assisted.sim.recoveryCount, 1);
  assert.equal(assisted.sim.lostRespawnCount, 0);

  const lost = setup(t, { ...AI_RUN_PROFILE });
  lost.spawn.roadDistance = () => SAFETY.maxRoadDistanceMetres + 1;
  assert.equal(lost.sim.step({ throttle: 1 }), 'recovered');
  assert.equal(lost.sim.termination, null);
  assert.equal(lost.sim.recoveryCount, 1);
  assert.equal(lost.sim.lostRespawnCount, 1);
  assert.equal(lost.sim.autoBrakeCount, 0);
  const position = lost.sim.car.body.translation();
  assert.ok(Math.hypot(position.x - lost.spawn.x, position.z - lost.spawn.z) < 2, 'returned to the checkpoint');
  lost.spawn.roadDistance = () => 0;
  assert.equal(lost.sim.step({}), 'advanced', 'assists stay off after the respawn');

  lost.sim.restart(lost.spawn);
  assert.equal(lost.sim.autoBrakeCount, 0);
  assert.equal(lost.sim.recoveryCount, 0);
  assert.equal(lost.sim.lostRespawnCount, 0);
});
