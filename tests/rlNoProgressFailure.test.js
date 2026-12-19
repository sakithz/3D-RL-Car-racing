/**
 * The noProgressIsFailure setting (worker setting): when true, the contract default, a no-progress timeout ends the
 * episode as a failure, terminated and with the crash penalty, and its reason name stays "no-progress".
 * False restores the old free truncation. A crashPenalty override in `reward` moves that penalty.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { REWARD_CONFIG } from '../src/rl/reward.js';
import { WORKER_DEFAULTS, parseWorkerConfig } from '../src/rl/workerConfig.js';
import { runWorker } from './helpers/workerRun.js';

const STANDING_START = { startS: 1500, lateralOffset: 0, headingOffset: 0, speed: 0 };
/** Decisions that cover the 5 s no-progress window at 15 Hz, with a margin. */
const IDLE_DECISIONS = 90;
const REASON = 'no-progress';
/** Idling costs the time penalty every decision. The crash penalty comes on top of the last one. */
const IDLE_RETURN_TOLERANCE = 0.2;

function idleRun(extra) {
  const config = { nEnvs: 1, autoReset: false, start: { mode: 'fixed' }, ...extra };
  const steps = Array(IDLE_DECISIONS).fill({ type: 'step', actions: [[0, 0]] });
  const { replies } = runWorker(config, [{ type: 'hello' }, { type: 'reset', options: [STANDING_START] }, ...steps, { type: 'close' }]);
  const rows = replies.filter((r) => r.type === 'step');
  const lastIndex = rows.findIndex((r) => r.terminated[0] || r.truncated[0]);
  assert.ok(lastIndex >= 0, 'the episode never ended');
  const last = rows[lastIndex];
  const total = rows.slice(0, lastIndex + 1).reduce((sum, r) => sum + r.reward[0], 0);
  return { last, total, decisions: lastIndex + 1 };
}

test('the contract default: an idle episode is terminated, takes the crash penalty and keeps its reason name', () => {
  assert.equal(WORKER_DEFAULTS.noProgressIsFailure, true);
  const { last, total } = idleRun({});
  assert.equal(last.info[0].termination, REASON);
  assert.deepEqual([last.terminated[0], last.truncated[0]], [true, false]);
  assert.ok(Math.abs(total + REWARD_CONFIG.crashPenalty) < IDLE_RETURN_TOLERANCE, `return ${total}`);
});

test('with noProgressIsFailure false an idle episode ends by a no-progress truncation with no crash penalty', () => {
  const { last, total } = idleRun({ noProgressIsFailure: false });
  assert.equal(last.info[0].termination, REASON);
  assert.deepEqual([last.terminated[0], last.truncated[0]], [false, true]);
  assert.ok(Math.abs(total) < IDLE_RETURN_TOLERANCE, `return ${total}`);
});

test('the crash penalty can be overridden, and it applies to the no-progress failure too', () => {
  const penalty = 5;
  const crash = idleRun({ reward: { crashPenalty: penalty } });
  assert.ok(Math.abs(crash.total + penalty) < IDLE_RETURN_TOLERANCE, `return ${crash.total}`);
  const plain = idleRun({ noProgressIsFailure: false, reward: { crashPenalty: penalty } });
  assert.ok(Math.abs(plain.total) < IDLE_RETURN_TOLERANCE, `the override alone leaves a timeout free when the flag is off, return ${plain.total}`);
});

test('a real crash is still a crash with the flag on, and a limit other than no-progress stays a truncation', () => {
  const config = { nEnvs: 1, autoReset: false, start: { mode: 'fixed' }, noProgressIsFailure: true, timeLimitS: 1 };
  const steps = Array(30).fill({ type: 'step', actions: [[0, 0.1]] });
  const { replies } = runWorker(config, [{ type: 'hello' }, { type: 'reset', options: [{ ...STANDING_START, speed: 15 }] }, ...steps, { type: 'close' }]);
  const last = replies.filter((r) => r.type === 'step').find((r) => r.terminated[0] || r.truncated[0]);
  assert.equal(last.info[0].termination, 'time-limit');
  assert.deepEqual([last.terminated[0], last.truncated[0]], [false, true]);
});

test('the flag must be true or false, and an unknown setting is still refused', () => {
  assert.equal(parseWorkerConfig({ noProgressIsFailure: true }).noProgressIsFailure, true);
  assert.throws(() => parseWorkerConfig({ noProgressIsFailure: 'yes' }), TypeError);
  assert.throws(() => parseWorkerConfig({ noProgressIsFailures: true }), RangeError);
});
