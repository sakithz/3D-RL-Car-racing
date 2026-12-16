import assert from 'node:assert/strict';
import test from 'node:test';
import { REWARD_CONFIG, compute, createReward } from '../src/rl/reward.js';

const ZERO_ACTION = [0, 0];
const info = (overrides = {}) => ({
  progress: 0,
  sMax: 0,
  laps: 0,
  lapTime: 0,
  termination: null,
  ...overrides,
});
const prevInfo = (overrides = {}) => ({
  progress: 0,
  sMax: 0,
  laps: 0,
  action: ZERO_ACTION,
  ...overrides,
});

test('reward config contains every weight with units', () => {
  assert.equal(REWARD_CONFIG.progressScale, 0.01);
  assert.equal(REWARD_CONFIG.timePenaltyPerDecision, 0.001);
  assert.equal(REWARD_CONFIG.steerChangePenalty, 0.005);
  assert.equal(REWARD_CONFIG.crashPenalty, 25);
  assert.equal(REWARD_CONFIG.lapBonus, 5);
  assert.deepEqual(REWARD_CONFIG.crashReasons,
    ['left-road', 'wall-hit', 'flipped', 'wrong-way']);
  assert.ok(Object.isFrozen(REWARD_CONFIG));
});

test('standing still earns negative reward', () => {
  const reward = compute(prevInfo(), info(), ZERO_ACTION, null);
  assert.equal(reward, -REWARD_CONFIG.timePenaltyPerDecision);
  assert.ok(reward < 0);
});

test('driving forward earns positive reward', () => {
  const reward = compute(prevInfo({ sMax: 10 }), info({ progress: 1, sMax: 11 }), [0, 0.5], null);
  assert.ok(reward > 0, `reward ${reward}`);
  assert.ok(Math.abs(reward - (REWARD_CONFIG.progressScale - REWARD_CONFIG.timePenaltyPerDecision)) < 1e-12);
});

test('crashing is worse than surviving a full 120 s episode even with maximum steering changes', () => {
  const decisionTicks = 4;
  const tickSeconds = 1 / 60;
  const decisionSeconds = decisionTicks * tickSeconds;
  const episodeSeconds = 120;
  const decisions = Math.round(episodeSeconds / decisionSeconds);
  assert.equal(decisions, 1800);

  const crash = compute(prevInfo(), info(), ZERO_ACTION, 'wall-hit');
  assert.equal(crash, -REWARD_CONFIG.timePenaltyPerDecision - REWARD_CONFIG.crashPenalty);

  let survivalTotal = 0;
  let previousAction = ZERO_ACTION;
  const slowSpeedMps = 1;
  const progressPerDecisionM = slowSpeedMps * decisionSeconds;
  for (let i = 0; i < decisions; i++) {
    const action = [i % 2 === 0 ? -1 : 1, 0.2];
    const transitionInfo = info({
      progress: progressPerDecisionM,
      sMax: progressPerDecisionM * (i + 1),
    });
    survivalTotal += compute(prevInfo({ sMax: progressPerDecisionM * i, action: previousAction }),
      transitionInfo, action, null);
    previousAction = action;
  }
  assert.ok(survivalTotal > crash, `survival ${survivalTotal} should beat crash ${crash}`);
});

test('the documented crash-penalty bound holds for the config', () => {
  const decisions = 120 * 15;
  const maxSteerChange = 2;
  const maxTimeAndSteer = decisions
    * (REWARD_CONFIG.timePenaltyPerDecision + maxSteerChange * REWARD_CONFIG.steerChangePenalty);
  assert.ok(Math.abs(maxTimeAndSteer - 19.8) < 1e-9);
  assert.ok(REWARD_CONFIG.crashPenalty > maxTimeAndSteer);
});

test('driving backwards does not earn progress reward', () => {
  const reward = compute(
    prevInfo({ sMax: 100, action: [0, 0] }),
    info({ progress: 0, sMax: 99 }),
    [0, -0.5],
    null,
  );
  assert.ok(reward <= 0, `reward ${reward}`);
  assert.equal(reward, -REWARD_CONFIG.timePenaltyPerDecision);

  const fallback = compute(prevInfo({ sMax: 100 }), info({ sMax: 90 }), ZERO_ACTION, null);
  assert.equal(fallback, -REWARD_CONFIG.timePenaltyPerDecision);
});

test('circling in place does not earn', () => {
  let total = 0;
  let previousAction = ZERO_ACTION;
  for (let i = 0; i < 120; i++) {
    const action = [i % 2 === 0 ? 1 : -1, 0];
    total += compute(prevInfo({ action: previousAction }), info({ progress: 0, laps: 0 }), action, null);
    previousAction = action;
  }
  assert.ok(total < 0, `total ${total}`);
  const steady = compute(prevInfo({ action: [1, 0] }), info(), [1, 0], null);
  assert.equal(steady, -REWARD_CONFIG.timePenaltyPerDecision);
});

test('steering change, lap bonus and crash reasons follow the contract', () => {
  const steerReward = compute(prevInfo({ action: [0.5, 0] }), info(), [-0.5, 0], null);
  assert.ok(Math.abs(steerReward - (-REWARD_CONFIG.timePenaltyPerDecision - REWARD_CONFIG.steerChangePenalty)) < 1e-12);

  const lapReward = compute(prevInfo({ laps: 0 }), info({ laps: 1 }), ZERO_ACTION, null);
  assert.equal(lapReward, REWARD_CONFIG.lapBonus - REWARD_CONFIG.timePenaltyPerDecision);

  for (const reason of REWARD_CONFIG.crashReasons) {
    const reward = compute(prevInfo(), info(), ZERO_ACTION, reason);
    assert.equal(reward, -REWARD_CONFIG.timePenaltyPerDecision - REWARD_CONFIG.crashPenalty, reason);
  }
  const truncated = compute(prevInfo(), info(), ZERO_ACTION, 'time-limit');
  assert.equal(truncated, -REWARD_CONFIG.timePenaltyPerDecision);
  assert.equal(compute(prevInfo(), info(), ZERO_ACTION, 'no-progress'), -REWARD_CONFIG.timePenaltyPerDecision);
});

test('a custom config is supported and default export uses the contract weights', () => {
  const custom = createReward({ ...REWARD_CONFIG, progressScale: 2, timePenaltyPerDecision: 0 });
  assert.equal(custom.compute(prevInfo(), info({ progress: 3 }), ZERO_ACTION, null), 6);
  assert.equal(compute(prevInfo(), info({ progress: 3 }), ZERO_ACTION, null), 3 * REWARD_CONFIG.progressScale
    - REWARD_CONFIG.timePenaltyPerDecision);
});
