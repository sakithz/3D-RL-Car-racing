import assert from 'node:assert/strict';
import test from 'node:test';
import { bodyRollRadians } from '../src/car/model.js';

test('the body leans out of a corner, and not at all when straight or parked', () => {
  assert.equal(bodyRollRadians(0, 1), 0);
  assert.equal(bodyRollRadians(20, 0), 0);
  // A left turn (positive yaw) lifts the left side: a positive lean.
  assert.ok(bodyRollRadians(20, 0.4) > 0);
  assert.ok(bodyRollRadians(20, -0.4) < 0);
});

test('the lean grows with lateral acceleration and is capped', () => {
  assert.ok(bodyRollRadians(10, 0.2) < bodyRollRadians(20, 0.2));
  assert.ok(Math.abs(bodyRollRadians(60, 2)) <= 0.06 + 1e-12);
});
