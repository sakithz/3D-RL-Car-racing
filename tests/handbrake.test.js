import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../src/config.js';
import { createVehicle } from '../src/physics/vehicle.js';
import { addPlane } from '../src/physics/carSurfaces.js';

await R.init();

/** Peak yaw rate (rad/s) of a car at 20 m/s that steers while the handbrake is held or not. */
function peakYawRate(handbrake) {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  try {
    const car = createVehicle(world, 'porsche', addPlane(world), {});
    for (let i = 0; i < 90; i++) { car.update({}); world.step(); }
    car.body.setLinvel({ x: 0, y: 0, z: 20 }, true);
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      car.update({ steering: 0.4, throttle: 0, handbrake });
      world.step();
      peak = Math.max(peak, Math.abs(car.body.angvel().y));
    }
    return peak;
  } finally {
    world.free();
  }
}

test('the handbrake makes the rear step out: much more yaw than without it', () => {
  const without = peakYawRate(false);
  const with_ = peakYawRate(true);
  assert.ok(with_ > 3 * without, `handbrake yaw ${with_} vs ${without}`);
});
