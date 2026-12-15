import test from 'node:test';
import assert from 'node:assert/strict';
import { BURNOUT, burnoutLevel } from '../src/car/burnout.js';

const HELD = { speedKmh: 0, throttle: 1, brake: 0, handbrake: true };

test('no burnout without a brake or handbrake held', () => {
  assert.equal(burnoutLevel({ ...HELD, handbrake: false, brake: 0 }), 0);
});

test('no burnout with light throttle', () => {
  assert.equal(burnoutLevel({ ...HELD, throttle: BURNOUT.minThrottle - 0.01 }), 0);
});

test('no burnout once the car is moving faster than the limit', () => {
  assert.equal(burnoutLevel({ ...HELD, speedKmh: BURNOUT.maxSpeedKmh + 1 }), 0);
});

test('a braked car at a standstill with full throttle burns out at full strength', () => {
  assert.equal(burnoutLevel({ ...HELD, handbrake: false, brake: 1 }), 1);
  assert.equal(burnoutLevel(HELD), 1);
});

test('strength falls off as the car speeds up towards the limit', () => {
  const slow = burnoutLevel({ ...HELD, speedKmh: 4 });
  const faster = burnoutLevel({ ...HELD, speedKmh: 10 });
  assert.ok(slow > faster && faster > 0);
});

test('strength stays between 0 and 1 for any input', () => {
  for (const throttle of [0, 0.5, 0.8, 1]) for (const speedKmh of [-20, 0, 7, 30]) {
    const level = burnoutLevel({ speedKmh, throttle, brake: 1, handbrake: false });
    assert.ok(level >= 0 && level <= 1);
  }
});
