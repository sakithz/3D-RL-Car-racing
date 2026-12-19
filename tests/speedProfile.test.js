import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SPEED_PROFILE_CONFIG,
  brakingSpeedLimit,
  createSpeedProfile,
  curvatureSpeedLimit,
} from '../tools/lib/speedProfile.js';

const CONFIG = Object.freeze({
  ...SPEED_PROFILE_CONFIG,
  aLatMaxMps2: 8,
  brakingDecelMps2: 10,
  brakingMargin: 1,
  topSpeedMps: 50,
  lookAheadM: 200,
  stepM: 10,
});

test('curvatureSpeedLimit applies v = sqrt(a_lat_max / |curvature|) and caps at top speed', () => {
  assert.equal(curvatureSpeedLimit(0, CONFIG), CONFIG.topSpeedMps);
  assert.ok(Math.abs(curvatureSpeedLimit(0.02, CONFIG) - 20) < 1e-12);
  assert.ok(Math.abs(curvatureSpeedLimit(-0.02, CONFIG) - 20) < 1e-12);
  assert.equal(curvatureSpeedLimit(1e-9, CONFIG), CONFIG.topSpeedMps);
  assert.ok(Math.abs(curvatureSpeedLimit(0.02, { ...CONFIG, aLatMaxMps2: 2 }) - 10) < 1e-12);
});

test('curvatureSpeedLimit treats non-finite curvature as straight', () => {
  assert.equal(curvatureSpeedLimit(Number.NaN, CONFIG), CONFIG.topSpeedMps);
  assert.equal(curvatureSpeedLimit(Number.POSITIVE_INFINITY, CONFIG), CONFIG.topSpeedMps);
});

test('brakingSpeedLimit inverts constant deceleration over the available distance', () => {
  const expected = Math.sqrt(20 * 20 + 2 * (CONFIG.brakingDecelMps2 * CONFIG.brakingMargin) * 100);
  assert.ok(Math.abs(brakingSpeedLimit(20, 100, CONFIG) - expected) < 1e-12);
  assert.equal(brakingSpeedLimit(20, 0, CONFIG), 20);
  assert.throws(() => brakingSpeedLimit(20, -1, CONFIG), /distanceM/);
});

test('invalid speed profile config is rejected with the offending field', () => {
  assert.throws(() => curvatureSpeedLimit(0, { ...CONFIG, aLatMaxMps2: 0 }), /aLatMaxMps2/);
  assert.throws(() => createSpeedProfile({ lapLength: 100, curvatureAt: () => 0 }, { ...CONFIG, stepM: -1 }), /stepM/);
  assert.throws(() => createSpeedProfile({ lapLength: 0, curvatureAt: () => 0 }, CONFIG), /lapLength/);
});

test('a constant-radius lap targets the curvature limit everywhere', () => {
  const track = { lapLength: 1000, curvatureAt: () => 0.02 };
  const profile = createSpeedProfile(track, CONFIG);
  assert.equal(profile.lapLength, 1000);
  assert.equal(profile.count, 100);
  assert.equal(profile.spacingM, 10);
  const samples = profile.sampleProfile();
  assert.equal(samples.length, 100);
  for (const sample of samples) {
    assert.ok(Math.abs(sample.cornerSpeedMps - 20) < 1e-12);
    assert.ok(Math.abs(sample.targetSpeedMps - 20) < 1e-12);
  }
  assert.ok(Math.abs(profile.targetSpeedAt(123.4) - 20) < 1e-12);
  assert.ok(Math.abs(profile.limitSpeedAt(123.4) - 20) < 1e-12);
});

test('braking look-ahead lowers the target before a corner and wraps/interpolates smoothly', () => {
  const track = {
    lapLength: 1000,
    curvatureAt: (s) => (s >= 500 && s < 1000 ? 0.02 : 0),
  };
  const profile = createSpeedProfile(track, CONFIG);
  const cornerTarget = 20;
  const decel = CONFIG.brakingDecelMps2 * CONFIG.brakingMargin;
  const expectedAt = (distanceM) => Math.sqrt(cornerTarget * cornerTarget + 2 * decel * distanceM);

  assert.ok(Math.abs(profile.targetSpeedAt(400) - expectedAt(100)) < 1e-9);
  assert.ok(Math.abs(profile.targetSpeedAt(490) - expectedAt(10)) < 1e-9);
  assert.ok(Math.abs(profile.targetSpeedAt(500) - cornerTarget) < 1e-9);
  assert.ok(Math.abs(profile.targetSpeedAt(800) - cornerTarget) < 1e-9);
  assert.equal(profile.limitSpeedAt(400), CONFIG.topSpeedMps);
  assert.ok(Math.abs(profile.limitSpeedAt(500) - cornerTarget) < 1e-12);

  const midway = (profile.targetSpeedAt(495));
  assert.ok(Math.abs(midway - (expectedAt(10) + cornerTarget) / 2) < 1e-9);
  assert.ok(Math.abs(profile.targetSpeedAt(-500) - profile.targetSpeedAt(500)) < 1e-9);
  assert.ok(Math.abs(profile.targetSpeedAt(1495) - profile.targetSpeedAt(495)) < 1e-9);
});

test('sample count rounds up and spacing tiles the exact lap length', () => {
  const profile = createSpeedProfile({ lapLength: 1005, curvatureAt: () => 0 }, CONFIG);
  assert.equal(profile.count, 101);
  assert.ok(Math.abs(profile.spacingM * profile.count - 1005) < 1e-12);
  assert.equal(profile.sampleProfile().length, 101);
});
