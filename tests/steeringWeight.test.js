import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../src/config.js';
import { createVehicle } from '../src/physics/vehicle.js';
import { addPlane } from '../src/physics/carSurfaces.js';

await R.init();

/** Wheel turn (rad) reached in 0.2 s of full lock, starting at the given speed. */
function turnAfterQuarterSecond(id, speed) {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  try {
    const car = createVehicle(world, id, addPlane(world), {});
    for (let i = 0; i < 90; i++) { car.update({}); world.step(); }
    car.body.setLinvel({ x: 0, y: 0, z: speed }, true);
    for (let i = 0; i < 12; i++) { car.update({ steering: 1 }); world.step(); }
    return Math.abs(car.controller.wheelSteering(0));
  } finally {
    world.free();
  }
}

for (const id of ['r34', 'g63']) {
  test(id + ' turns the wheel more slowly at speed than parked', () => {
    assert.ok(turnAfterQuarterSecond(id, 30) < turnAfterQuarterSecond(id, 0) * 0.8);
  });
}

test('the heavier G63 loses more turning rate at speed than the R34', () => {
  const r34 = turnAfterQuarterSecond('r34', 30) / turnAfterQuarterSecond('r34', 0);
  const g63 = turnAfterQuarterSecond('g63', 30) / turnAfterQuarterSecond('g63', 0);
  assert.ok(g63 < r34, `g63 ${g63} vs r34 ${r34}`);
});
