import assert from 'node:assert/strict';
import test from 'node:test';
import { runLap } from '../tools/lib/lapRun.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const scene = await loadCollisionScene();

test('the bot drives the first 250 m of Spa at 20 m/s with no failures', async () => {
  const result = await runLap({ scene, targetSpeed: 20, lamps: false, distanceM: 250 });
  assert.equal(result.finished, true);
  assert.deepEqual(result.failures, []);
  assert.ok(result.timeS > 10 && result.timeS < 25, `took ${result.timeS}s`);
});

test('a failure is recorded with its position and cause, and the run carries on past it', async () => {
  // A car that is never allowed to move stalls, is moved on, and stalls again.
  const result = await runLap({ scene, targetSpeed: 0, lamps: false, distanceM: 70 });
  assert.ok(result.failures.length >= 2);
  const [first, second] = result.failures;
  assert.equal(first.cause, 'stalled');
  for (const key of ['s', 'x', 'z', 'timeS']) assert.ok(Number.isFinite(first[key]), key);
  assert.ok(second.s > first.s);
});
