import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OBSERVATION_CONFIG,
  OBSERVATION_HIGH,
  OBSERVATION_LOW,
  OBSERVATION_NAMES,
  OBSERVATION_SIZE,
  build,
  createObsBuilder,
} from '../src/rl/obsBuilder.js';

const wrap = (s, lapLength) => ((s % lapLength) + lapLength) % lapLength;

/** A closed piecewise-constant synthetic track with curvature (1/m) and road widths (m). */
function piecewiseTrack(lapLength, regions) {
  const at = (s) => {
    const w = wrap(s, lapLength);
    for (const region of regions) {
      if (w >= region.start && w < region.end) return region;
    }
    return regions[regions.length - 1];
  };
  return {
    lapLength,
    curvatureAt: (s) => at(s).curvature,
    halfWidthsAt: (s) => ({ left: at(s).left, right: at(s).right }),
  };
}

const OVAL_RADIUS_M = 50;
const OVAL_STRAIGHT_M = 100;
const OVAL_CURVE_M = Math.PI * OVAL_RADIUS_M;
const OVAL_LENGTH_M = 2 * OVAL_STRAIGHT_M + 2 * OVAL_CURVE_M;
const oval = piecewiseTrack(OVAL_LENGTH_M, [
  { start: 0, end: 100, curvature: 0, left: 5, right: 5 },
  { start: 100, end: 100 + OVAL_CURVE_M, curvature: 1 / OVAL_RADIUS_M, left: 5, right: 5 },
  { start: 100 + OVAL_CURVE_M, end: 200 + OVAL_CURVE_M, curvature: 0, left: 5, right: 5 },
  { start: 200 + OVAL_CURVE_M, end: OVAL_LENGTH_M, curvature: 1 / OVAL_RADIUS_M, left: 5, right: 5 },
]);

const HAIRPIN_RADIUS_M = 8;
const HAIRPIN_START_M = 230;
const HAIRPIN_END_M = HAIRPIN_START_M + Math.PI * HAIRPIN_RADIUS_M;
const FIGURE_LENGTH_M = 600;
const figure = piecewiseTrack(FIGURE_LENGTH_M, [
  { start: 0, end: 100, curvature: 0, left: 4, right: 3 },
  { start: 100, end: 200, curvature: -0.01, left: 5, right: 4 },
  { start: 200, end: HAIRPIN_START_M, curvature: 0, left: 4, right: 3 },
  { start: HAIRPIN_START_M, end: HAIRPIN_END_M, curvature: 1 / HAIRPIN_RADIUS_M, left: 6, right: 2 },
  { start: HAIRPIN_END_M, end: 350, curvature: 0, left: 4, right: 3 },
  { start: 350, end: 450, curvature: 0.02, left: 5, right: 4 },
  { start: 450, end: FIGURE_LENGTH_M, curvature: 0, left: 4, right: 3 },
]);

function stateAt(overrides = {}) {
  return {
    localVelocity: { forward: 0, lateral: 0 },
    yawRate: 0,
    steeringAngle: 0,
    surfaces: ['asphalt', 'asphalt', 'asphalt', 'asphalt'],
    ...overrides,
  };
}

function progressAt(s, overrides = {}) {
  return { s, lateralOffset: 0, headingError: 0, ...overrides };
}

const close = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);

test('observation spec matches the contract length and order', () => {
  assert.equal(OBSERVATION_NAMES.length, 19);
  assert.equal(OBSERVATION_SIZE, 19);
  assert.equal(OBSERVATION_LOW.length, 19);
  assert.equal(OBSERVATION_HIGH.length, 19);
  assert.deepEqual(OBSERVATION_NAMES.slice(0, 9), [
    'forwardSpeed', 'lateralSpeed', 'yawRate', 'steeringAngle', 'lastSteer',
    'lastThrottleBrake', 'lateralOffsetRatio', 'headingErrorSin', 'headingErrorCos',
  ]);
  assert.equal(OBSERVATION_NAMES[9], 'curvature10');
  assert.equal(OBSERVATION_NAMES[14], 'curvature300');
  assert.equal(OBSERVATION_NAMES[17], 'offAsphaltFraction');
  assert.equal(OBSERVATION_NAMES[18], 'requiredCornerSpeed');
  assert.ok(OBSERVATION_LOW.every((value) => value === -1));
  assert.ok(OBSERVATION_HIGH.every((value) => value === 1));
});

test('the default builder returns one vector of the contract length', () => {
  const obs = build(stateAt({ localVelocity: { forward: 20, lateral: -2 } }),
    progressAt(123), [0.25, -0.5]);
  assert.equal(obs.length, 19);
  assert.ok(obs.every(Number.isFinite));
});

test('oval look-ahead curvature, half-widths and required corner speed are correct', () => {
  const builder = createObsBuilder(oval);
  const obs = builder.build(stateAt(), progressAt(60), [0, 0]);
  assert.equal(obs.length, 19);
  // s = 60: 10 -> 70 straight, 20 -> 80 straight, 40 -> 100 curve, 80 -> 140 curve,
  // 160 -> 220 curve, 300 -> 360 curve (the second curve starts at 357.08 m).
  close(obs[9], 0);
  close(obs[10], 0);
  close(obs[11], (1 / OVAL_RADIUS_M) * 40 / OBSERVATION_CONFIG.curvatureAngleScaleRad);
  close(obs[12], (1 / OVAL_RADIUS_M) * 80 / OBSERVATION_CONFIG.curvatureAngleScaleRad);
  close(obs[13], 1);
  close(obs[14], 1);
  close(obs[15], 5 / OBSERVATION_CONFIG.halfWidthScaleM);
  close(obs[16], 5 / OBSERVATION_CONFIG.halfWidthScaleM);
  const expectedSpeed = Math.sqrt(OBSERVATION_CONFIG.maxLateralAccelMps2 * OVAL_RADIUS_M)
    / OBSERVATION_CONFIG.requiredSpeedMaxMps;
  close(obs[18], expectedSpeed);

  const straightAhead = builder.build(stateAt(), progressAt(0), [0, 0]);
  assert.equal(straightAhead[9], 0);
  assert.equal(straightAhead[10], 0);
  assert.equal(straightAhead[11], 0);
});

test('figure with a tight hairpin has the right look-ahead curvature values', () => {
  const builder = createObsBuilder(figure);
  const s = 220;
  const obs = builder.build(stateAt(), progressAt(s), [0, 0]);
  // s = 220: 10 -> 230 (start of hairpin), 20 -> 240 hairpin, 40 -> 260 straight,
  // 80 -> 300 straight, 160 -> 380 left bend, 300 -> 520 straight.
  close(obs[9], (1 / HAIRPIN_RADIUS_M) * 10 / OBSERVATION_CONFIG.curvatureAngleScaleRad);
  close(obs[10], (1 / HAIRPIN_RADIUS_M) * 20 / OBSERVATION_CONFIG.curvatureAngleScaleRad);
  close(obs[11], 0);
  close(obs[12], 0);
  close(obs[13], 1); // 0.02 * 160 / 3 > 1, clipped
  close(obs[14], 0);
  close(obs[18], Math.sqrt(OBSERVATION_CONFIG.maxLateralAccelMps2 / (1 / HAIRPIN_RADIUS_M))
    / OBSERVATION_CONFIG.requiredSpeedMaxMps);
});

test('half-widths use the road 40 m ahead, not the current position', () => {
  const builder = createObsBuilder(figure);
  const obs = builder.build(stateAt(), progressAt(210), [0, 0]);
  // 210 + 40 = 250, inside the hairpin where left/right widths are 6/2 m.
  close(obs[15], 6 / OBSERVATION_CONFIG.halfWidthScaleM);
  close(obs[16], 2 / OBSERVATION_CONFIG.halfWidthScaleM);
});

test('state-derived elements follow the contract scales and signs', () => {
  const builder = createObsBuilder(oval);
  const obs = builder.build(
    stateAt({
      localVelocity: { forward: 40, lateral: -10 },
      yawRate: 1,
      steeringAngle: -0.3,
      surfaces: ['asphalt', 'kerb', 'grass', 'asphalt'],
    }),
    progressAt(0, { lateralOffset: 2.5, headingError: Math.PI / 6 }),
    [-0.5, 0.75],
  );
  close(obs[0], 40 / OBSERVATION_CONFIG.forwardSpeedScaleMps);
  close(obs[1], -10 / OBSERVATION_CONFIG.lateralSpeedScaleMps);
  close(obs[2], 1 / OBSERVATION_CONFIG.yawRateScaleRadps);
  close(obs[3], -0.3 / OBSERVATION_CONFIG.steeringAngleScaleRad);
  close(obs[4], -0.5);
  close(obs[5], 0.75);
  close(obs[6], 2.5 / 5); // oval half-width is 5 m both sides
  close(obs[7], Math.sin(Math.PI / 6));
  close(obs[8], Math.cos(Math.PI / 6));
  close(obs[17], 2 / 4);
});

test('100k random states are finite, length 19 and inside the clip range', () => {
  const builder = createObsBuilder(figure);
  const surfaces = ['asphalt', 'kerb', 'grass', 'gravel', 'air'];
  let seed = 123456789;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const signed = (scale) => (random() * 2 - 1) * scale;

  for (let i = 0; i < 100000; i++) {
    const state = stateAt({
      localVelocity: { forward: signed(200), lateral: signed(60) },
      yawRate: signed(10),
      steeringAngle: signed(2),
      surfaces: Array.from({ length: 4 }, () => surfaces[Math.floor(random() * surfaces.length)]),
    });
    const progress = progressAt(random() * FIGURE_LENGTH_M, {
      lateralOffset: signed(100),
      headingError: signed(10),
    });
    const action = [signed(2), signed(2)];
    const obs = builder.build(state, progress, action);
    assert.equal(obs.length, 19);
    for (const value of obs) {
      assert.ok(Number.isFinite(value), `non-finite observation at state ${i}`);
      assert.ok(value >= OBSERVATION_CONFIG.clipMin && value <= OBSERVATION_CONFIG.clipMax,
        `out of clip range: ${value}`);
    }
  }
});
