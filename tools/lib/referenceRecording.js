/**
 * Records clean reference-driver laps as JSONL: each row is a contract
 * observation and the driver's clean action plus the executed (possibly noisy)
 * action. Starts come from the seeded random start sampler.
 */
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { once } from 'node:events';
import { OBSERVATION_NAMES } from '../../src/rl/obsBuilder.js';
import { START_SAMPLER_CONFIG, createStartSampler } from '../../src/rl/startSampler.js';

export const REFERENCE_RECORDING_CONFIG = Object.freeze({
  /** Clean laps to record for each condition. */
  lapCount: 20,
  /** Seed for random starts in the clean-action condition. */
  startSeed: 20261219,
  /** Added to startSeed for the noisy-action condition. */
  noisyStartSeedOffset: 50000,
  /** Base seed for the Gaussian action noise in the noisy condition. */
  noiseSeedOffset: 100000,
  /** Gaussian standard deviation on the normalised steer action, [-1, 1]. */
  steerNoiseStd: 0.001,
  /** Gaussian standard deviation on the normalised throttleBrake action, [-1, 1]. */
  throttleBrakeNoiseStd: 0.001,
  /** Upper bound on attempts per condition before giving up. */
  maxAttemptsPerCondition: 200,
  /** Decimal places kept in recorded vectors and lap statistics. */
  decimals: 5,
  /** Default git-ignored output path, relative to the working directory. */
  outputPath: 'runs/reference-driver-imitation.jsonl',
});

function round(value, decimals) {
  const scale = 10 ** decimals;
  return Math.round(value * scale) / scale;
}

function roundVector(values, decimals) {
  return values.map((value) => round(value, decimals));
}

function positive(value, name) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be positive, got ${value}`);
  return value;
}

function validateConfig(config) {
  for (const key of ['steerNoiseStd', 'throttleBrakeNoiseStd']) {
    if (!Number.isFinite(config[key]) || config[key] < 0) {
      throw new RangeError(`${key} must be a non-negative finite number, got ${config[key]}`);
    }
  }
  for (const key of ['lapCount', 'maxAttemptsPerCondition']) {
    if (!Number.isInteger(config[key]) || config[key] < 1) {
      throw new RangeError(`${key} must be a positive integer, got ${config[key]}`);
    }
  }
  positive(config.startSeed, 'startSeed');
  positive(config.noiseSeedOffset, 'noiseSeedOffset');
  if (!Number.isInteger(config.decimals) || config.decimals < 0) {
    throw new RangeError(`decimals must be a non-negative integer, got ${config.decimals}`);
  }
}

async function writeLine(stream, line) {
  if (!stream.write(`${line}\n`)) await once(stream, 'drain');
}

/**
 * Streams clean laps for the clean-action and noisy-action conditions to JSONL.
 *
 * @param {object} options
 * @param {object} options.runner from createReferenceLapRunner
 * @param {string} [options.outputPath]
 * @param {typeof REFERENCE_RECORDING_CONFIG} [options.config]
 * @param {(event: object) => void} [options.onProgress]
 */
export async function recordReferenceDataset({
  runner,
  outputPath = REFERENCE_RECORDING_CONFIG.outputPath,
  config = REFERENCE_RECORDING_CONFIG,
  onProgress = () => {},
}) {
  validateConfig(config);
  await mkdir(dirname(outputPath), { recursive: true });
  const stream = createWriteStream(outputPath, { encoding: 'utf8' });
  let streamError = null;
  stream.on('error', (error) => {
    streamError = error;
  });

  const failures = [];
  let stepCount = 0;
  let attemptsTotal = 0;
  const recordedByCondition = { clean: 0, noisy: 0 };

  try {
    const meta = {
      type: 'meta',
      version: 1,
      track: 'spa',
      car: runner.runConfig.car,
      profile: 'training',
      action: ['steer', 'throttleBrake'],
      observationNames: OBSERVATION_NAMES,
      lapCountPerCondition: config.lapCount,
      startSampler: { ...START_SAMPLER_CONFIG, mode: 'random' },
      speedConfig: runner.speedConfig,
      driverConfig: runner.driverConfig,
      runConfig: runner.runConfig,
      recordingConfig: config,
    };
    await writeLine(stream, JSON.stringify(meta));

    const conditions = [
      {
        name: 'clean',
        noisy: false,
        startSeed: config.startSeed,
        noise: null,
      },
      {
        name: 'noisy',
        noisy: true,
        startSeed: config.startSeed + config.noisyStartSeedOffset,
        noise: {
          steerStd: config.steerNoiseStd,
          throttleBrakeStd: config.throttleBrakeNoiseStd,
        },
      },
    ];

    for (const condition of conditions) {
      const sampler = createStartSampler({
        config: { ...START_SAMPLER_CONFIG, mode: 'random' },
        lapLength: runner.track.lapLength,
        halfWidthsAt: runner.track.halfWidthsAt,
      });
      sampler.seed(condition.startSeed);
      let attempts = 0;
      let recorded = 0;

      while (recorded < config.lapCount) {
        if (attempts >= config.maxAttemptsPerCondition) {
          throw new Error(
            `Recorded only ${recorded}/${config.lapCount} clean laps for condition "${condition.name}" in ${attempts} attempts`,
          );
        }
        attempts += 1;
        attemptsTotal += 1;
        const start = sampler.next();
        const noise = condition.noisy
          ? {
              ...condition.noise,
              seed: config.noiseSeedOffset + attempts,
            }
          : null;
        const result = runner.runLap({ start, noise, record: true });

        if (!result.clean) {
          const failure = {
            condition: condition.name,
            lap: recorded,
            attempt: attempts,
            cause: result.cause,
            s: round(result.s, 2),
            timeS: round(result.timeS, 3),
            x: round(result.x, 3),
            y: round(result.y, 3),
            z: round(result.z, 3),
            speedMps: round(result.speedMps, 3),
            startS: round(start.startS, 3),
          };
          failures.push(failure);
          onProgress({ type: 'discard', ...failure });
          continue;
        }

        const lapRow = {
          type: 'lap',
          condition: condition.name,
          lap: recorded,
          attempt: attempts,
          startSeed: condition.startSeed,
          noiseSeed: noise?.seed ?? null,
          noise,
          start: {
            startS: round(start.startS, config.decimals),
            lateralOffset: round(start.lateralOffset, config.decimals),
            headingOffset: round(start.headingOffset, config.decimals),
            speed: round(start.speed, config.decimals),
          },
          clean: true,
          timeS: round(result.timeS, config.decimals),
          distanceM: round(result.sMax, config.decimals),
          topSpeedMps: round(result.topSpeedMps, config.decimals),
          averageSpeedMps: round(result.averageSpeedMps, config.decimals),
          maxAbsLateralOffsetM: round(result.maxAbsLateralOffsetM, config.decimals),
          steps: result.pairs.length,
        };
        await writeLine(stream, JSON.stringify(lapRow));

        for (let step = 0; step < result.pairs.length; step += 1) {
          const pair = result.pairs[step];
          const stepRow = {
            type: 'step',
            condition: condition.name,
            lap: recorded,
            step,
            observation: roundVector(pair.observation, config.decimals),
            action: roundVector(pair.action, config.decimals),
            executedAction: roundVector(pair.executedAction, config.decimals),
          };
          await writeLine(stream, JSON.stringify(stepRow));
          stepCount += 1;
        }

        recorded += 1;
        recordedByCondition[condition.name] = recorded;
        onProgress({ type: 'recorded', condition: condition.name, lap: recorded, total: config.lapCount, attempt: attempts, timeS: lapRow.timeS });
      }
    }

    if (streamError) throw streamError;
  } finally {
    stream.end();
    await once(stream, 'close');
  }

  return {
    outputPath,
    lapCountPerCondition: config.lapCount,
    recordedByCondition,
    attempts: attemptsTotal,
    failures,
    stepCount,
  };
}
