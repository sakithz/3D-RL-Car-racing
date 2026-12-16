import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { createDrivingInput } from '../src/input/drivingInput.js';
import { addPlane } from '../src/physics/carSurfaces.js';
import { createVehicle } from '../src/physics/vehicle.js';

await R.init();

for (const code of ['ShiftLeft', 'ShiftRight']) {
  test(`${code} boosts while it is held`, () => {
    const listeners = {};
    const target = { addEventListener: (type, handler) => { listeners[type] = handler; }, removeEventListener() {} };
    const input = createDrivingInput({ target, getGamepads: () => [] });
    assert.equal(input.poll().boost, false);
    listeners.keydown({ code, shiftKey: true });
    assert.equal(input.poll().boost, true);
    assert.equal(input.poll().boost, true);
    listeners.keyup({ code });
    assert.equal(input.poll().boost, false);
  });
}

/** Velocity along the car after `steps` of the given input, starting settled at `startMs`. */
function speedAfter(id, startMs, steps, input) {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 60;
  const car = createVehicle(world, id, addPlane(world));
  for (let i = 0; i < 90; i++) { car.update({ brake: 1 }); world.step(); }
  car.body.setLinvel({ x: 0, y: 0, z: startMs }, true);
  for (let i = 0; i < steps; i++) { car.update(input); world.step(); }
  const speed = car.body.linvel().z;
  world.free();
  return speed;
}

for (const id of ['porsche', 'g63']) {
  test(`${id} accelerates clearly harder with boost`, () => {
    const gain = (boost) => speedAfter(id, 25, 120, { throttle: 1, boost }) - 25;
    assert.ok(gain(true) > gain(false) * 1.25, `${gain(true)} vs ${gain(false)}`);
  });

  test(`${id} gets nothing from boost without the accelerator`, () => {
    assert.equal(speedAfter(id, 25, 60, { boost: true }), speedAfter(id, 25, 60, {}));
  });

  test(`${id} gets nothing from boost in reverse`, () => {
    assert.equal(speedAfter(id, 0, 90, { throttle: -1, boost: true }), speedAfter(id, 0, 90, { throttle: -1 }));
  });
}
