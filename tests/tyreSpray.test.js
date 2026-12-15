import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createTyreSpray } from '../src/ui/tyreSpray.js';

function setup() {
  const spray = createTyreSpray(new Scene());
  const car = {
    body: {
      linvel: () => ({ x: 0, y: 0, z: car.speed }),
      rotation: () => ({ x: 0, y: 0, z: 0, w: 1 }),
    },
    surfaces: ['asphalt'],
    spec: { wheels: [{ centre: [1, 0, 1], width: 0.3 }] },
    controller: {
      wheelIsInContact: () => car.grounded,
      wheelContactPoint: () => ({ x: 1, y: 0, z: 1 }),
      wheelContactNormal: () => ({ x: 0, y: 1, z: 0 }),
    },
    grounded: true,
  };
  function step(speed, amount = 1) {
    car.speed = speed;
    spray.update(1/60, car, amount, 600);
    return spray.points.geometry.drawRange.count;
  }
  return { car, spray, step };
}

test('water spray follows tyre contact, speed, rainfall and reverse motion', () => {
  const { car, spray, step } = setup();
  assert.equal(step(0), 0);
  car.grounded = false;
  assert.equal(step(32), 0);
  car.grounded = true;
  const slow = step(8);
  assert.ok(slow > 0);
  spray.clear();
  const fast = step(32);
  assert.ok(fast > slow);
  spray.clear();
  assert.equal(step(-32), fast);
  spray.clear();
  assert.ok(step(32, 0.7) < fast);
  assert.equal(step(32, 0), 0);
  assert.equal(spray.points.visible, false);
});

test('spray uses a fixed buffer, dissipates on stopping and clears on reset', () => {
  const { spray, step } = setup();
  const buffer = spray.points.geometry.getAttribute('position');
  for (let i = 0; i < 240; i++) assert.ok(step(50) <= buffer.count);
  assert.ok(buffer.array.every(Number.isFinite));
  for (let i = 0; i < 60; i++) step(0);
  assert.equal(spray.points.visible, false);
  step(25);
  spray.clear();
  assert.equal(spray.points.geometry.drawRange.count, 0);
});
