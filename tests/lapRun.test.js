import assert from 'node:assert/strict';
import test from 'node:test';
import { runLap } from '../tools/lib/lapRun.js';
import { createReferenceLapRunner } from '../tools/lib/referenceRun.js';
import { LAP_REFERENCES } from '../src/ui/lapHistory.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const scene = await loadCollisionScene();

/** The start line is 125 m before the La Source braking zone; the bot must not stall before it. */
const PIT_STRAIGHT_M = 120;
const TARGET_SPEED_MS = 20;

test('the bot drives the pit straight to the La Source braking zone at 20 m/s with no failures', async () => {
  const result = await runLap({ scene, targetSpeed: TARGET_SPEED_MS, lamps: false, distanceM: PIT_STRAIGHT_M });
  assert.equal(result.finished, true);
  assert.deepEqual(result.failures, []);
  // It starts from rest, so it takes longer than the distance at full speed, but not twice as long.
  const atSpeedS = PIT_STRAIGHT_M / TARGET_SPEED_MS;
  assert.ok(result.timeS > atSpeedS && result.timeS < 2 * atSpeedS, `took ${result.timeS}s`);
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

test('the chart reference laps are the clean laps the runners measure', async () => {
  const [speedProfileReference, purePursuitReference] = LAP_REFERENCES;
  const runner = await createReferenceLapRunner({ scene });
  try {
    const speedProfileLap = runner.runLap();
    assert.equal(speedProfileLap.clean, true);
    assert.ok(
      Math.abs(speedProfileLap.timeS - speedProfileReference.seconds) < 1e-6,
      `speed-profile lap took ${speedProfileLap.timeS}`,
    );
  } finally {
    runner.dispose();
  }
  const purePursuitLap = await runLap({
    scene,
    targetSpeed: purePursuitReference.speedMs,
    lamps: true,
  });
  assert.deepEqual(purePursuitLap.failures, []);
  assert.ok(
    Math.abs(purePursuitLap.timeS - purePursuitReference.seconds) < 1e-6,
    `16 m/s took ${purePursuitLap.timeS}`,
  );
});
