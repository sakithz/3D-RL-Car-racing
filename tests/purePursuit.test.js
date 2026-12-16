import assert from 'node:assert/strict';
import test from 'node:test';
import { createPurePursuit, LAP_BOT } from '../tools/lib/purePursuit.js';

/** A straight track along +Z. */
const track = { pointAt: (s) => ({ x: 0, y: 0, z: s, headingRad: 0 }) };
const drive = createPurePursuit(track, { wheelbaseM: 2.45, config: LAP_BOT });
const car = (overrides) => ({ x: 0, z: 100, headingRad: 0, speed: 20, s: 100, ...overrides });

test('goes straight when on the line and aligned', () => {
  assert.ok(Math.abs(drive(car({}), 20).steering) < 1e-9);
});

test('steers right (positive) when the car is left of the line', () => {
  assert.ok(drive(car({ x: 2 }), 20).steering > 0);
});

test('steers left (negative) when the car is right of the line', () => {
  assert.ok(drive(car({ x: -2 }), 20).steering < 0);
});

test('steers back when the car points left of the track', () => {
  assert.ok(drive(car({ headingRad: 0.4 }), 20).steering > 0);
});

test('accelerates below the target speed and brakes above it, never both', () => {
  const slow = drive(car({ speed: 5 }), 20);
  assert.ok(slow.throttle > 0 && slow.brake === 0);
  const fast = drive(car({ speed: 35 }), 20);
  assert.ok(fast.brake > 0 && fast.throttle === 0);
});

test('every control stays in range', () => {
  for (const x of [-40, 0, 40]) for (const headingRad of [-3, 0, 3]) for (const speed of [-5, 0, 90]) {
    const c = drive(car({ x, headingRad, speed }), 40);
    assert.ok(Math.abs(c.steering) <= 1 && c.throttle >= 0 && c.throttle <= 1 && c.brake >= 0 && c.brake <= 1);
  }
});
