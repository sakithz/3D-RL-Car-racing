import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../src/config.js';
import { addPlane } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { engines, powertrain, torqueAt } from '../src/physics/powertrain.js';
import { damageCorners, frictionFactor } from '../src/physics/tyres.js';

await R.init();

function setup(t, options = {}) {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  t.after(() => world.free());
  return createDrivingPhysics(world, 'porsche', addPlane(world), { training: true, ...options });
}

test('gear ratios change tractive force, shifts interrupt torque, reverse drives backwards', () => {
  assert.equal(torqueAt(engines.porsche.curve, 4400), 425);
  assert.equal(torqueAt(engines.g63.curve, 3000), 950);
  const drive = powertrain('porsche', 0.347);
  const first = drive.update(10, 1, 1/60);
  assert.ok(first > 0);
  assert.equal(drive.update(26, 1, 1/60), 0);
  assert.equal(drive.state.gear, 2);
  const second = drive.update(26, 1, 0.2);
  assert.ok(second > 0 && second < first);
  assert.ok(drive.update(0, -1, 1/60) < 0);
  assert.equal(drive.state.gear, -1);
});

test('seeded sensor error is stable per tick and control delay clears on reset', t => {
  const sim = setup(t, { latencyMs: 50, seed: 17, speedNoise: 0.4, yawNoise: 0.03 });
  const start = sim.telemetry.observation;
  assert.notEqual(start.speedMps, sim.telemetry.speedMps);
  for (let i = 0; i < 3; i++) {
    sim.step({ throttle: 1 });
    assert.equal(sim.telemetry.action.throttle, undefined);
  }
  sim.step({});
  assert.equal(sim.telemetry.action.throttle, 1);
  sim.reset();
  assert.deepEqual(sim.telemetry.observation, start);
  sim.step({});
  assert.equal(sim.telemetry.action.throttle, undefined);
});

test('rain lengthens stopping distance and changing weather preserves position and tyre state', t => {
  const sim = setup(t);
  function stop(wetness) {
    sim.reset();
    sim.car.body.setLinvel({ x: 0, y: 0, z: 25 }, true);
    const p = sim.car.body.translation();
    sim.setWeather({ ambientC: 20, wetness });
    assert.deepEqual(sim.car.body.translation(), p);
    for (let i = 0; i < 400 && sim.car.body.linvel().z > 0.1; i++) sim.step({ brake: 1 });
    assert.ok(Math.abs(sim.car.body.linvel().z) < 0.1);
    return sim.car.body.translation().z;
  }
  const dry = stop(0);
  assert.ok(stop(1) > dry * 1.25);
  assert.throws(() => sim.setWeather({ wetness: 5, ambientC: 10 }), RangeError);
});

test('turning heats and wears tyres and produces lateral and longitudinal slip', t => {
  const sim = setup(t);
  for (let i = 0; i < 100; i++) sim.step({ throttle: 1, steering: 0.35 });
  const tyre = sim.telemetry.tyres[0];
  assert.ok(tyre.temperatureC > 20 && tyre.wear > 0);
  assert.ok(Math.abs(tyre.slipAngleRad) > 0.001 && tyre.slipRatio > 0);
  assert.ok(frictionFactor({ ...tyre, wear: 1 }, 0) < frictionFactor(tyre, 0));
});

test('corner impact affects alignment, suspension and traction until repair', t => {
  const sim = setup(t, { training: false });
  const car = sim.car;
  const [x, , z] = car.spec.wheels[0].centre;
  damageCorners(car, { amount: 50, point: { x, z }, type: 'wall' });
  sim.step({ throttle: 1 });
  assert.ok(car.tyres[0].wheelDamage > car.tyres[1].wheelDamage);
  assert.ok(Math.abs(car.controller.wheelSteering(0)) > 0.01);
  assert.ok(car.controller.wheelSuspensionStiffness(0) < car.controller.wheelSuspensionStiffness(2));
  sim.changeCar('g63');
  assert.equal(sim.car.tyres[0].wheelDamage, 0);
  sim.changeCar('porsche');
  assert.ok(sim.car.tyres[0].wheelDamage > 0);
  sim.repair();
  sim.step({ throttle: 1 });
  assert.equal(sim.car.controller.wheelSteering(0), 0);
  assert.equal(sim.car.tyres[0].wheelDamage, 0);
});
