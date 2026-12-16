import assert from 'node:assert/strict';
import test from 'node:test';
import { ENV_DEFAULTS } from '../src/rl/defaults.js';
import { createTruncation, TRUNCATION_REASON } from '../src/rl/truncation.js';
import { PHYSICS } from '../src/config.js';

const dt = PHYSICS.timeStepSeconds;
const limits = (overrides = {}) => createTruncation({
  timeLimitS: ENV_DEFAULTS.timeLimitS,
  noProgressWindowS: ENV_DEFAULTS.noProgressWindowS,
  noProgressMetres: ENV_DEFAULTS.noProgressMetres,
  tickSeconds: dt,
  ...overrides,
});

test('the default time limit is 120 s of simulated time, and it ends the episode on that tick', () => {
  const rule = limits({ noProgressWindowS: 1000 });
  const ticks = Math.round(120 / dt);
  for (let t = 1; t < ticks; t++) assert.equal(rule.update({ ticks: t, progressM: t * 0.5 }), null, `tick ${t}`);
  assert.equal(rule.update({ ticks, progressM: 1000 }), TRUNCATION_REASON.timeLimit);
});

test('no new best progress of 1 m in 5 s truncates, on the tick the window closes', () => {
  const rule = limits();
  const window = Math.round(5 / dt);
  for (let t = 1; t < window; t++) assert.equal(rule.update({ ticks: t, progressM: 0 }), null, `tick ${t}`);
  assert.equal(rule.update({ ticks: window, progressM: 0 }), TRUNCATION_REASON.noProgress);
});

test('a gain of 1 m restarts the 5 s window', () => {
  const rule = limits();
  const window = Math.round(5 / dt);
  assert.equal(rule.update({ ticks: 100, progressM: 1 }), null);
  assert.equal(rule.update({ ticks: 100 + window - 1, progressM: 1 }), null);
  assert.equal(rule.update({ ticks: 100 + window, progressM: 1 }), TRUNCATION_REASON.noProgress);
});

test('creeping forward by less than 1 m does not count as a new best', () => {
  const rule = limits();
  const window = Math.round(5 / dt);
  // 0.5 m of progress in the first second, then 0.4 m more: still under the 1 m gain from the best.
  assert.equal(rule.update({ ticks: 60, progressM: 0.5 }), null);
  assert.equal(rule.update({ ticks: 120, progressM: 0.9 }), null);
  assert.equal(rule.update({ ticks: window, progressM: 0.9 }), TRUNCATION_REASON.noProgress);
});

test('reset clears the best progress and the window', () => {
  const rule = limits();
  rule.update({ ticks: 200, progressM: 30 });
  rule.reset();
  const window = Math.round(5 / dt);
  assert.equal(rule.update({ ticks: window, progressM: 0 }), TRUNCATION_REASON.noProgress);
});

test('a time limit that is not a whole number of ticks still counts whole ticks', () => {
  const rule = createTruncation({ timeLimitS: 0.1, noProgressWindowS: 1000, noProgressMetres: 1, tickSeconds: dt });
  assert.equal(rule.update({ ticks: 5, progressM: 0 }), null);
  assert.equal(rule.update({ ticks: 6, progressM: 0 }), TRUNCATION_REASON.timeLimit);
});
