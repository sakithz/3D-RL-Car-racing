import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OBSERVATION_NAMES } from '../src/rl/obsBuilder.js';
import { REFERENCE_RECORDING_CONFIG, recordReferenceDataset } from '../tools/lib/referenceRecording.js';

function fakeRunner() {
  const calls = { clean: 0, noisy: 0 };
  return {
    track: { lapLength: 1000, halfWidthsAt: () => ({ left: 5, right: 5 }) },
    runConfig: { car: 'porsche' },
    speedConfig: { marker: 'speed' },
    driverConfig: { marker: 'driver' },
    runLap({ start, noise, record }) {
      const condition = noise ? 'noisy' : 'clean';
      calls[condition] += 1;
      const clean = !(condition === 'noisy' && calls[condition] === 1);
      const action = [0.1, 0.2];
      return {
        start,
        clean,
        cause: clean ? null : 'left-road',
        timeS: clean ? 100 + start.startS / 10 : 50,
        s: clean ? 0.2 : 400,
        sMax: clean ? 1000.2 : 400,
        x: clean ? 1 : 2,
        y: 3,
        z: clean ? 4 : 5,
        speedMps: clean ? 20 : 10,
        topSpeedMps: 30,
        averageSpeedMps: 25,
        maxAbsLateralOffsetM: 1.25,
        pairs: record
          ? [
              {
                observation: [0.5, -0.25],
                action,
                executedAction: noise ? [0.55, 0.16] : action,
              },
              {
                observation: [0.6, -0.15],
                action: [0.05, 0.3],
                executedAction: noise ? [0, 0.34] : [0.05, 0.3],
              },
            ]
          : undefined,
      };
    },
  };
}

const CONFIG = Object.freeze({
  ...REFERENCE_RECORDING_CONFIG,
  lapCount: 2,
  startSeed: 123,
  noisyStartSeedOffset: 100,
  noiseSeedOffset: 1000,
  steerNoiseStd: 0.05,
  throttleBrakeNoiseStd: 0.04,
  maxAttemptsPerCondition: 10,
  decimals: 3,
  outputPath: 'unused.jsonl',
});

test('streams clean and noisy laps as JSONL with retries and rounded vectors', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'reference-recording-'));
  const outputPath = join(directory, 'nested', 'dataset.jsonl');
  const progress = [];
  try {
    const summary = await recordReferenceDataset({
      runner: fakeRunner(),
      outputPath,
      config: CONFIG,
      onProgress: (event) => progress.push(event),
    });
    assert.equal(summary.outputPath, outputPath);
    assert.equal(summary.lapCountPerCondition, 2);
    assert.deepEqual(summary.recordedByCondition, { clean: 2, noisy: 2 });
    assert.equal(summary.attempts, 5);
    assert.equal(summary.stepCount, 8);
    assert.equal(summary.failures.length, 1);
    assert.deepEqual(
      {
        condition: summary.failures[0].condition,
        lap: summary.failures[0].lap,
        attempt: summary.failures[0].attempt,
        cause: summary.failures[0].cause,
        s: summary.failures[0].s,
        timeS: summary.failures[0].timeS,
        x: summary.failures[0].x,
        y: summary.failures[0].y,
        z: summary.failures[0].z,
        speedMps: summary.failures[0].speedMps,
      },
      { condition: 'noisy', lap: 0, attempt: 1, cause: 'left-road', s: 400, timeS: 50, x: 2, y: 3, z: 5, speedMps: 10 },
    );
    assert.equal(progress.filter((event) => event.type === 'discard').length, 1);
    assert.equal(progress.filter((event) => event.type === 'recorded').length, 4);

    const lines = (await readFile(outputPath, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(lines.length, 1 + 4 + 8);
    const [meta] = lines;
    assert.equal(meta.type, 'meta');
    assert.equal(meta.version, 1);
    assert.equal(meta.track, 'spa');
    assert.equal(meta.car, 'porsche');
    assert.deepEqual(meta.action, ['steer', 'throttleBrake']);
    assert.deepEqual(meta.observationNames, OBSERVATION_NAMES);
    assert.equal(meta.lapCountPerCondition, 2);
    assert.equal(meta.startSampler.mode, 'random');
    assert.deepEqual(meta.speedConfig, { marker: 'speed' });
    assert.deepEqual(meta.driverConfig, { marker: 'driver' });
    assert.equal(meta.recordingConfig.lapCount, 2);

    const laps = lines.filter((line) => line.type === 'lap');
    assert.equal(laps.length, 4);
    const cleanLaps = laps.filter((lap) => lap.condition === 'clean');
    assert.equal(cleanLaps.length, 2);
    assert.deepEqual(cleanLaps.map((lap) => lap.attempt), [1, 2]);
    assert.deepEqual(cleanLaps.map((lap) => lap.noiseSeed), [null, null]);
    assert.ok(cleanLaps.every((lap) => lap.startSeed === 123 && lap.clean === true && lap.steps === 2));
    assert.ok(cleanLaps.every((lap) => lap.timeS === Math.round((100 + lap.start.startS / 10) * 1000) / 1000));

    const noisyLaps = laps.filter((lap) => lap.condition === 'noisy');
    assert.equal(noisyLaps.length, 2);
    assert.deepEqual(noisyLaps.map((lap) => lap.attempt), [2, 3]);
    assert.deepEqual(noisyLaps.map((lap) => lap.noiseSeed), [1002, 1003]);
    assert.ok(noisyLaps.every((lap) => lap.startSeed === 223));
    assert.deepEqual(noisyLaps[0].noise, { steerStd: 0.05, throttleBrakeStd: 0.04, seed: 1002 });
    assert.equal(noisyLaps[0].start.lateralOffset, Number(noisyLaps[0].start.lateralOffset.toFixed(3)));

    const steps = lines.filter((line) => line.type === 'step');
    assert.equal(steps.length, 8);
    const cleanStep = steps.find((step) => step.condition === 'clean' && step.lap === 0 && step.step === 0);
    assert.deepEqual(cleanStep.observation, [0.5, -0.25]);
    assert.deepEqual(cleanStep.action, [0.1, 0.2]);
    assert.deepEqual(cleanStep.executedAction, [0.1, 0.2]);
    const noisyStep = steps.find((step) => step.condition === 'noisy' && step.lap === 0 && step.step === 0);
    assert.equal(noisyStep.lap, 0);
    assert.deepEqual(noisyStep.action, [0.1, 0.2]);
    assert.deepEqual(noisyStep.executedAction, [0.55, 0.16]);
    assert.ok(!JSON.stringify(steps).includes('null'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('rejects invalid recording config before creating a file', async () => {
  await assert.rejects(
    () => recordReferenceDataset({ runner: fakeRunner(), config: { ...CONFIG, lapCount: 0 } }),
    /lapCount/,
  );
  await assert.rejects(
    () => recordReferenceDataset({ runner: fakeRunner(), config: { ...CONFIG, steerNoiseStd: -1 } }),
    /steerNoiseStd/,
  );
});

test('throws after the attempt cap when clean laps cannot be found', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'reference-recording-fail-'));
  const outputPath = join(directory, 'dataset.jsonl');
  const alwaysFailRunner = {
    ...fakeRunner(),
    runLap() {
      return {
        clean: false,
        cause: 'wall',
        s: 1,
        timeS: 1,
        x: 0,
        y: 0,
        z: 0,
        speedMps: 0,
      };
    },
  };
  try {
    await assert.rejects(
      () => recordReferenceDataset({
        runner: alwaysFailRunner,
        outputPath,
        config: { ...CONFIG, lapCount: 1, maxAttemptsPerCondition: 1 },
      }),
      /Recorded only 0\/1 clean laps/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
