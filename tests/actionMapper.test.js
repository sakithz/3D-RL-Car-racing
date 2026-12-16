import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTION_MAPPER_CONFIG, createActionMapper } from '../src/rl/actionMapper.js';

const EPSILON = 1e-12;
const { steerRateLimitPerDecision, decisionRateHz, steerUnitDeg, steerRateLimitDegPerS, maxTrainingSpeedKmh, kmhPerMps } =
  ACTION_MAPPER_CONFIG;

test('steering rate limit is configured in degrees per second and matches the contract per decision', () => {
  assert.equal(steerRateLimitPerDecision, 0.25);
  assert.equal(decisionRateHz, 15);
  assert.equal(steerRateLimitDegPerS, steerRateLimitPerDecision * decisionRateHz * steerUnitDeg);
  assert.equal(steerRateLimitDegPerS, 675);
});

test('a sudden full-lock input is rate limited per decision', () => {
  const mapper = createActionMapper();
  assert.equal(mapper.lastSteer, 0);
  const expected = [0.25, 0.5, 0.75, 1, 1];
  for (const value of expected) {
    const controls = mapper.map([1, 0]);
    assert.ok(Math.abs(controls.steering - value) < EPSILON, `expected ${value}, got ${controls.steering}`);
    assert.ok(Math.abs(mapper.lastSteer - value) < EPSILON);
  }
  // Reversing to full left changes by at most the same limit each decision.
  assert.equal(mapper.map([-1, 0]).steering, 0.75);
  assert.equal(mapper.map([-1, 0]).steering, 0.5);
});

test('the rate limit is applied after clipping the requested action to the contract range', () => {
  const clipped = createActionMapper();
  const oversized = createActionMapper();
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(oversized.map([5, 0]), clipped.map([1, 0]));
  }
  for (const requested of [-100, -1, 0, 1, 100]) {
    const controls = createActionMapper().map([requested, 0]);
    assert.ok(controls.steering >= ACTION_MAPPER_CONFIG.steerMin);
    assert.ok(controls.steering <= ACTION_MAPPER_CONFIG.steerMax);
  }
});

test('a single step never changes steering by more than the configured limit', () => {
  const mapper = createActionMapper();
  let previous = 0;
  for (const requested of [1, -1, 1, 0.3, -0.8, 1, -1]) {
    const { steering } = mapper.map([requested, 0]);
    assert.ok(Math.abs(steering - previous) <= steerRateLimitPerDecision + EPSILON);
    previous = steering;
  }
});

test('reset forgets the remembered steering', () => {
  const mapper = createActionMapper();
  mapper.map([1, 0]);
  mapper.map([1, 0]);
  assert.ok(mapper.lastSteer > 0);
  mapper.reset();
  assert.equal(mapper.lastSteer, 0);
  assert.equal(mapper.map([1, 0]).steering, 0.25);
});

test('throttle is cut above the training speed cap and below it throttle passes through', () => {
  const mapper = createActionMapper();
  const capMps = maxTrainingSpeedKmh / kmhPerMps;
  const below = mapper.map([0, 0.8], { forwardSpeedMps: capMps - 1 });
  assert.equal(below.throttle, 0.8);
  assert.equal(below.brake, 0);
  const atCap = mapper.map([0, 0.8], { forwardSpeedMps: capMps });
  assert.equal(atCap.throttle, 0.8);
  const above = mapper.map([0, 0.8], { forwardSpeedMps: capMps + 1 });
  assert.equal(above.throttle, 0);
  assert.equal(above.brake, 0);
  const braking = mapper.map([0, -0.8], { forwardSpeedMps: capMps + 20 });
  assert.equal(braking.throttle, 0);
  assert.equal(braking.brake, 0.8);
  const coasting = mapper.map([0, 0], { forwardSpeedMps: capMps + 20 });
  assert.equal(coasting.throttle, 0);
  assert.equal(coasting.brake, 0);
});

test('throttle and brake are never both pressed for any sign of throttleBrake', () => {
  const mapper = createActionMapper();
  for (const throttleBrake of [-1, -0.75, -0.01, 0, 0.01, 0.75, 1]) {
    for (const forwardSpeedMps of [0, 20, 70]) {
      const controls = mapper.map([0, throttleBrake], { forwardSpeedMps });
      assert.equal(controls.throttle > 0 && controls.brake > 0, false, `both pressed for ${throttleBrake}`);
      if (throttleBrake > 0 && forwardSpeedMps * kmhPerMps <= maxTrainingSpeedKmh) {
        assert.equal(controls.throttle, throttleBrake);
        assert.equal(controls.brake, 0);
      }
      if (throttleBrake < 0) {
        assert.equal(controls.throttle, 0);
        assert.equal(controls.brake, -throttleBrake);
      }
    }
  }
});

test('the mapper is deterministic and reset restores the same outputs', () => {
  const script = [
    [[0.6, 0.7], { forwardSpeedMps: 10 }],
    [[0.9, -0.4], { forwardSpeedMps: 30 }],
    [[-0.8, 1], { forwardSpeedMps: 60 }],
    [[-0.8, 1], { forwardSpeedMps: 60 }],
    [[0, 0.2], { forwardSpeedMps: 0 }],
  ];
  const first = createActionMapper();
  const second = createActionMapper();
  const a = script.map(([action, context]) => first.map(action, context));
  const b = script.map(([action, context]) => second.map(action, context));
  assert.deepEqual(a, b);
  first.reset();
  const again = script.map(([action, context]) => first.map(action, context));
  assert.deepEqual(again, a);
});

test('invalid action values fall back to zero and outputs stay inside physics bounds', () => {
  const mapper = createActionMapper();
  const controls = mapper.map([Number.NaN, Infinity]);
  assert.deepEqual(controls, { steering: 0, throttle: 0, brake: 0 });
  for (const throttleBrake of [-5, -1, 0, 1, 5]) {
    const out = mapper.map([0, throttleBrake]);
    assert.ok(out.throttle >= 0 && out.throttle <= 1);
    assert.ok(out.brake >= 0 && out.brake <= 1);
  }
  // Object-shaped actions work like arrays.
  assert.deepEqual(createActionMapper().map({ steer: 1, throttleBrake: 0.5 }), { steering: 0.25, throttle: 0.5, brake: 0 });
});
