import assert from 'node:assert/strict';
import test from 'node:test';
import { OBSERVATION_SIZE } from '../src/rl/obsBuilder.js';
import {
  REFERENCE_EVALUATION_CONFIG,
  REFERENCE_RUN_CONFIG,
  createActionNoise,
  createReferenceLapRunner,
  evaluateReferenceRandomStarts,
} from '../tools/lib/referenceRun.js';
import { SPEED_PROFILE_CONFIG } from '../tools/lib/speedProfile.js';
import { REFERENCE_DRIVER_CONFIG } from '../tools/lib/referenceDriver.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

test('action noise is seeded, Gaussian-bounded and clipped to the contract action range', () => {
  const first = createActionNoise({ steerStd: 0.2, throttleBrakeStd: 0.2, seed: 42 });
  const second = createActionNoise({ steerStd: 0.2, throttleBrakeStd: 0.2, seed: 42 });
  const other = createActionNoise({ steerStd: 0.2, throttleBrakeStd: 0.2, seed: 43 });
  const a = first.apply([0, 0]);
  const b = second.apply([0, 0]);
  const c = other.apply([0, 0]);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  for (const value of a) assert.ok(value >= -1 && value <= 1);

  const wild = createActionNoise({ steerStd: 100, throttleBrakeStd: 100, seed: 7 });
  for (let i = 0; i < 100; i += 1) {
    for (const value of wild.apply([1, -1])) assert.ok(value >= -1 && value <= 1);
  }
  const zero = createActionNoise({ steerStd: 0, throttleBrakeStd: 0, seed: 7 });
  assert.deepEqual(zero.apply([0.25, -0.5]), [0.25, -0.5]);
  assert.throws(() => createActionNoise({ steerStd: -1, throttleBrakeStd: 0, seed: 1 }), /steerStd/);
  assert.throws(() => createActionNoise({ steerStd: 0, throttleBrakeStd: 0, seed: Number.NaN }), /seed/);
});

test('random-start evaluation uses the seeded start sampler and summarizes failures', () => {
  let calls = 0;
  const fakeRunner = {
    track: { lapLength: 1000, halfWidthsAt: () => ({ left: 5, right: 5 }) },
    runLap({ start }) {
      calls += 1;
      const clean = calls !== 2;
      return {
        clean,
        cause: clean ? null : 'left-road',
        timeS: 100 + start.startS / 100,
        s: clean ? 0.5 : 500 + calls,
        x: 1,
        y: 2,
        z: 3,
        speedMps: 10,
        topSpeedMps: 40,
        averageSpeedMps: 20,
        maxAbsLateralOffsetM: 1.5,
      };
    },
  };
  const summary = evaluateReferenceRandomStarts({ runner: fakeRunner, lapCount: 4, seed: 123 });
  assert.equal(summary.lapCount, 4);
  assert.equal(summary.seed, 123);
  assert.equal(summary.cleanCount, 3);
  assert.equal(summary.cleanRate, 0.75);
  assert.equal(summary.results.length, 4);
  assert.equal(summary.results[1].clean, false);
  assert.equal(summary.results[1].cause, 'left-road');
  assert.ok(summary.bestCleanTimeS <= summary.worstCleanTimeS);
  assert.ok(summary.meanCleanTimeS >= summary.bestCleanTimeS && summary.meanCleanTimeS <= summary.worstCleanTimeS);

  calls = 0;
  const repeated = evaluateReferenceRandomStarts({ runner: fakeRunner, lapCount: 4, seed: 123 });
  assert.deepEqual(repeated, summary);
});

test('standing-start default reference lap is clean and records contract pairs and trace', async () => {
  const scene = await loadCollisionScene();
  const runner = await createReferenceLapRunner({ scene });
  try {
    const result = runner.runLap({ record: true, trace: true });
    assert.equal(result.finished, true);
    assert.equal(result.clean, true);
    assert.equal(result.cause, null);
    assert.ok(result.finished);
    assert.ok(Math.abs(result.timeS - 169.8666666667) < 0.02, `timeS=${result.timeS}`);
    assert.ok(result.topSpeedMps > 54 && result.topSpeedMps < 55);
    assert.ok(result.averageSpeedMps > 39 && result.averageSpeedMps < 40);
    assert.equal(result.decisions, 2548);
    assert.equal(result.pairs.length, result.decisions);
    assert.equal(result.trace.length, result.decisions + 1);
    assert.equal(result.trace[0].distanceM, 0);
    assert.ok(result.trace.every((sample) => (
      Number.isFinite(sample.s)
      && Number.isFinite(sample.distanceM)
      && Number.isFinite(sample.speedMps)
      && Number.isFinite(sample.targetSpeedMps)
      && Number.isFinite(sample.curvatureLimitMps)
    )));
    assert.ok(result.trace[result.trace.length - 1].distanceM >= runner.speedProfile.lapLength);
    for (const pair of result.pairs) {
      assert.equal(pair.observation.length, OBSERVATION_SIZE);
      assert.ok(pair.observation.every((value) => Number.isFinite(value)));
      assert.equal(pair.action.length, 2);
      assert.deepEqual(pair.executedAction, pair.action);
    }
    assert.equal(runner.speedConfig, SPEED_PROFILE_CONFIG);
    assert.equal(runner.driverConfig, REFERENCE_DRIVER_CONFIG);
    assert.equal(runner.runConfig, REFERENCE_RUN_CONFIG);
    assert.equal(SPEED_PROFILE_CONFIG.aLatMaxMps2, 12.8);
    assert.equal(SPEED_PROFILE_CONFIG.brakingMargin, 0.6);
    assert.equal(REFERENCE_EVALUATION_CONFIG.lapCount, 10);
  } finally {
    runner.dispose();
  }
});

test('a disposed runner refuses further laps', async () => {
  const scene = await loadCollisionScene();
  const runner = await createReferenceLapRunner({ scene });
  runner.dispose();
  assert.throws(() => runner.runLap(), /disposed/);
});
