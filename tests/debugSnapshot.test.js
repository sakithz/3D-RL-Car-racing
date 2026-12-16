import assert from 'node:assert/strict';
import test from 'node:test';
import { OBSERVATION_NAMES } from '../src/rl/obsBuilder.js';
import {
  DEBUG_SNAPSHOT_CONFIG,
  buildDebugSnapshot,
  formatNumber,
  observationRows,
} from '../src/debug/debugSnapshot.js';

const observation = OBSERVATION_NAMES.map((_, index) => index / 10);

test('observation rows carry the contract names in vector order', () => {
  const rows = observationRows(observation);
  assert.equal(rows.length, 19);
  assert.deepEqual(rows.map((row) => row.name), [...OBSERVATION_NAMES]);
  assert.deepEqual(rows.map((row) => row.index), OBSERVATION_NAMES.map((_, index) => index));
  assert.equal(rows[18].value, 1.8);
  assert.throws(() => observationRows([0, 0]), RangeError);
  assert.throws(() => observationRows(null), RangeError);
});

test('debug snapshot labels observation, action, reward, termination and lap progress', () => {
  const snapshot = buildDebugSnapshot({
    observation,
    lastAction: [0.25, -0.5],
    reward: -0.01234,
    totalReward: 1.23456,
    terminationReason: 'left-road',
    progressInfo: { s: 100.5, sMax: 250.25, laps: 1, wrongWay: true },
    decisionIndex: 17,
  });
  assert.equal(snapshot.decisionIndex, 17);
  assert.deepEqual(snapshot.observation, observation);
  assert.equal(snapshot.lastActionText, '[0.250, -0.500]');
  assert.equal(snapshot.rewardText, '-0.0123');
  assert.equal(snapshot.totalReward, 1.23456);
  assert.equal(snapshot.terminationReason, 'left-road');
  assert.equal(snapshot.terminationText, 'left-road');
  assert.deepEqual(snapshot.progress, { s: 100.5, sMax: 250.25, laps: 1, wrongWay: true });
  assert.deepEqual(snapshot.progressText, { s: '100.50 m', sMax: '250.25 m', laps: '1', wrongWay: 'YES' });
});

test('running episodes show no termination reason and keep progress defaults', () => {
  const snapshot = buildDebugSnapshot({ observation });
  assert.equal(snapshot.terminationReason, null);
  assert.equal(snapshot.terminationText, DEBUG_SNAPSHOT_CONFIG.noTerminationReason);
  assert.deepEqual(snapshot.lastAction, [0, 0]);
  assert.deepEqual(snapshot.progress, { s: 0, sMax: 0, laps: 0, wrongWay: false });
  assert.equal(snapshot.progressText.wrongWay, 'no');
});

test('formatNumber rounds fixed decimals and avoids negative zero', () => {
  assert.equal(formatNumber(-0.00001, 4), '0.0000');
  assert.equal(formatNumber(2, 2), '2.00');
  assert.equal(formatNumber(Number.NaN, 2), '0.00');
});
