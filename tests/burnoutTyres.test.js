import test from 'node:test';
import assert from 'node:assert/strict';
import { BURNOUT_TYRE, createBurnoutTyres } from '../src/physics/burnoutTyres.js';

const DT = 1 / 120;
const wheel = (overrides = {}) => ({ index: 2, radius: 0.35, load: 3800, forwardSpeed: 0, driveTorque: 2200, ...overrides });

test('a held rear wheel spins up under drive torque', () => {
  const tyres = createBurnoutTyres();
  for (let i = 0; i < 120; i++) tyres.step(DT, [wheel()]);
  assert.ok(tyres.spin(2) > 20, `spin ${tyres.spin(2)}`);
});

test('the car is pushed forward with at most the sliding friction limit per wheel', () => {
  const tyres = createBurnoutTyres();
  let force = 0;
  for (let i = 0; i < 600; i++) force = tyres.step(DT, [wheel()]);
  assert.ok(force <= BURNOUT_TYRE.slidingFriction * 3800 + 1e-6);
  assert.ok(force > 0.9 * BURNOUT_TYRE.slidingFriction * 3800);
});

test('no drive torque and no spin means no force', () => {
  const tyres = createBurnoutTyres();
  assert.equal(tyres.step(DT, [wheel({ driveTorque: 0 })]), 0);
});

test('stopping the model clears spin but keeps the visual angle', () => {
  const tyres = createBurnoutTyres();
  for (let i = 0; i < 60; i++) tyres.step(DT, [wheel()]);
  const angle = tyres.angle(2);
  tyres.stop();
  assert.equal(tyres.spin(2), 0);
  assert.equal(tyres.angle(2), angle);
});

test('reset clears spin and visual angle', () => {
  const tyres = createBurnoutTyres();
  for (let i = 0; i < 60; i++) tyres.step(DT, [wheel()]);
  tyres.reset();
  assert.equal(tyres.spin(2), 0);
  assert.equal(tyres.angle(2), 0);
});
