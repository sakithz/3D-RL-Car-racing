import assert from 'node:assert/strict';
import test from 'node:test';
import { REFERENCE_DRIVER_CONFIG, createReferenceDriver } from '../tools/lib/referenceDriver.js';
import { LAP_BOT } from '../tools/lib/purePursuit.js';

const track = { pointAt: (s) => ({ x: 0, y: 0, z: s, headingRad: 0 }) };
const speedProfile = { targetSpeedAt: () => 20 };
const driver = createReferenceDriver(track, {
  wheelbaseM: 2.45,
  speedProfile,
  config: REFERENCE_DRIVER_CONFIG,
});

const car = (overrides = {}) => ({
  x: 0,
  z: 100,
  headingRad: 0,
  speed: 20,
  s: 100,
  ...overrides,
});

test('reference driver keeps the pure-pursuit defaults and adds contract pedal gains', () => {
  assert.equal(REFERENCE_DRIVER_CONFIG.lookAheadS, LAP_BOT.lookAheadS);
  assert.equal(REFERENCE_DRIVER_CONFIG.maxWheelAngleRad, LAP_BOT.maxWheelAngleRad);
  assert.ok(REFERENCE_DRIVER_CONFIG.throttleGainPerMs > 0);
  assert.ok(REFERENCE_DRIVER_CONFIG.brakeGainPerMs > 0);
  assert.ok(REFERENCE_DRIVER_CONFIG.brakeDeadbandMs >= 0);
});

test('outputs a two-element contract action [steer, throttleBrake] in [-1, 1]', () => {
  const action = driver.action(car());
  assert.ok(Array.isArray(action));
  assert.equal(action.length, 2);
  for (const value of action) {
    assert.ok(Number.isFinite(value));
    assert.ok(value >= -1 && value <= 1);
  }
});

test('steering follows pure-pursuit sign: right when left of the line, left when right', () => {
  assert.ok(Math.abs(driver.action(car())[0]) < 1e-9);
  assert.ok(driver.action(car({ x: 2 }))[0] > 0);
  assert.ok(driver.action(car({ x: -2 }))[0] < 0);
  assert.ok(driver.action(car({ headingRad: 0.4 }))[0] > 0);
  assert.ok(driver.action(car({ headingRad: -0.4 }))[0] < 0);
});

test('throttleBrake is positive below target speed and negative above target speed', () => {
  assert.ok(driver.action(car({ speed: 5 }))[1] > 0);
  assert.ok(driver.action(car({ speed: 35 }))[1] < 0);
  assert.ok(Math.abs(driver.action(car({ speed: 20 }))[1]) <= REFERENCE_DRIVER_CONFIG.brakeDeadbandMs);
});

test('target speed lookup uses the car progress s on every decision', () => {
  const seen = [];
  const custom = createReferenceDriver(track, {
    wheelbaseM: 2.45,
    speedProfile: {
      targetSpeedAt: (s) => {
        seen.push(s);
        return 20;
      },
    },
  });
  custom.action(car({ s: 123.5 }));
  custom.action(car({ s: 456.25 }));
  assert.deepEqual(seen, [123.5, 456.25]);
});

test('extreme states keep both action components within contract bounds', () => {
  for (const x of [-40, 0, 40]) {
    for (const headingRad of [-3, 0, 3]) {
      for (const speed of [-5, 0, 90]) {
        for (const value of driver.action(car({ x, headingRad, speed }))) {
          assert.ok(Number.isFinite(value));
          assert.ok(value >= -1 && value <= 1, `out of range: ${value}`);
        }
      }
    }
  }
});
