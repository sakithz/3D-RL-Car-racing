/**
 * Runs the reference driver through the contract action layer on the headless
 * training environment. Every decision maps one [steer, throttleBrake] action
 * through src/rl/actionMapper.js and holds the mapped controls for 4 ticks.
 */
import { PHYSICS } from '../../src/config.js';
import { createEnv } from '../../src/rl/env.js';
import { ACTION_MAPPER_CONFIG, createActionMapper } from '../../src/rl/actionMapper.js';
import { createObsBuilder } from '../../src/rl/obsBuilder.js';
import { TERMINATION_CONFIG, createTermination } from '../../src/rl/termination.js';
import { curvatureAt, halfWidthsAt, lapLength, loadCentreline, pointAt } from '../../src/track/centreline.js';
import { createLapProgress } from '../../src/track/lapProgress.js';
import { START_SAMPLER_CONFIG, createStartSampler } from '../../src/rl/startSampler.js';
import dimensions from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { REFERENCE_DRIVER_CONFIG, createReferenceDriver } from './referenceDriver.js';
import { SPEED_PROFILE_CONFIG, createSpeedProfile } from './speedProfile.js';

export const REFERENCE_RUN_CONFIG = Object.freeze({
  car: 'porsche',
  /** Physics ticks per contract decision, from the action layer's decision rate. */
  decisionTicks: Math.round(1 / (PHYSICS.timeStepSeconds * ACTION_MAPPER_CONFIG.decisionRateHz)),
  /** Contract lap time limit, s. Also the termination time-limit threshold. */
  timeLimitS: 900,
  /** Contract no-progress limits. */
  noProgressWindowS: 5,
  noProgressMetres: 1,
  /** Keep the environment's own truncation limits out of the way; the contract termination checks them. */
  envTimeLimitS: 1e9,
  envNoProgressWindowS: 1e9,
  envNoProgressMetres: 1e9,
});

export const REFERENCE_EVALUATION_CONFIG = Object.freeze({
  lapCount: 10,
  seed: 20261219,
  decimals: 4,
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createGaussian(random) {
  let spare = null;
  return () => {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    let u = 0;
    while (u === 0) u = random();
    const v = random();
    const magnitude = Math.sqrt(-2 * Math.log(u));
    spare = magnitude * Math.sin(2 * Math.PI * v);
    return magnitude * Math.cos(2 * Math.PI * v);
  };
}

/**
 * Seeded Gaussian action noise, clipped to the contract action bounds.
 * @param {{ steerStd: number, throttleBrakeStd: number, seed: number }} options
 */
export function createActionNoise({ steerStd, throttleBrakeStd, seed }) {
  for (const [name, value] of [['steerStd', steerStd], ['throttleBrakeStd', throttleBrakeStd]]) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be a non-negative finite number`);
  }
  if (!Number.isFinite(seed)) throw new RangeError(`seed must be a finite number, got ${seed}`);
  const gaussian = createGaussian(createRandom(seed));
  return Object.freeze({
    /** @param {[number, number]} action */
    apply(action) {
      return [
        clamp(action[0] + steerStd * gaussian(), -1, 1),
        clamp(action[1] + throttleBrakeStd * gaussian(), -1, 1),
      ];
    },
  });
}

function round(value, decimals) {
  const scale = 10 ** decimals;
  return Math.round(value * scale) / scale;
}

/**
 * Runs the driver from seeded random starts and summarizes cleanliness/times.
 * The same seed gives the same start sequence.
 *
 * @param {object} options
 * @param {object} options.runner from createReferenceLapRunner
 * @param {number} [options.lapCount]
 * @param {number} [options.seed]
 * @param {typeof REFERENCE_EVALUATION_CONFIG} [options.config]
 */
export function evaluateReferenceRandomStarts({
  runner,
  lapCount = REFERENCE_EVALUATION_CONFIG.lapCount,
  seed = REFERENCE_EVALUATION_CONFIG.seed,
  config = REFERENCE_EVALUATION_CONFIG,
}) {
  if (!Number.isInteger(lapCount) || lapCount < 1) throw new RangeError(`lapCount must be a positive integer, got ${lapCount}`);
  if (!Number.isFinite(seed)) throw new RangeError(`seed must be finite, got ${seed}`);
  if (!Number.isInteger(config.decimals) || config.decimals < 0) {
    throw new RangeError(`decimals must be a non-negative integer, got ${config.decimals}`);
  }
  const sampler = createStartSampler({
    config: { ...START_SAMPLER_CONFIG, mode: 'random' },
    lapLength: runner.track.lapLength,
    halfWidthsAt: runner.track.halfWidthsAt,
  });
  sampler.seed(seed);
  const results = [];
  for (let index = 0; index < lapCount; index += 1) {
    const start = sampler.next();
    const result = runner.runLap({ start });
    results.push({
      index,
      start: {
        startS: round(start.startS, config.decimals),
        lateralOffset: round(start.lateralOffset, config.decimals),
        headingOffset: round(start.headingOffset, config.decimals),
        speed: round(start.speed, config.decimals),
      },
      clean: result.clean,
      cause: result.cause,
      timeS: round(result.timeS, config.decimals),
      progressS: round(result.s, config.decimals),
      x: round(result.x, config.decimals),
      y: round(result.y, config.decimals),
      z: round(result.z, config.decimals),
      speedMps: round(result.speedMps, config.decimals),
      topSpeedMps: round(result.topSpeedMps, config.decimals),
      averageSpeedMps: round(result.averageSpeedMps, config.decimals),
      maxAbsLateralOffsetM: round(result.maxAbsLateralOffsetM, config.decimals),
    });
  }
  const cleanResults = results.filter((result) => result.clean);
  const cleanTimes = cleanResults.map((result) => result.timeS);
  const totalCleanTime = cleanTimes.reduce((sum, timeS) => sum + timeS, 0);
  return {
    lapCount,
    seed,
    cleanCount: cleanResults.length,
    cleanRate: cleanResults.length / lapCount,
    bestCleanTimeS: cleanTimes.length ? Math.min(...cleanTimes) : null,
    meanCleanTimeS: cleanTimes.length ? round(totalCleanTime / cleanTimes.length, config.decimals) : null,
    worstCleanTimeS: cleanTimes.length ? Math.max(...cleanTimes) : null,
    results,
  };
}

/**
 * Builds one reusable headless runner for the reference driver.
 *
 * @param {object} options
 * @param {object} options.scene collision scene from addSpa
 * @param {typeof SPEED_PROFILE_CONFIG} [options.speedConfig]
 * @param {typeof REFERENCE_DRIVER_CONFIG} [options.driverConfig]
 * @param {typeof REFERENCE_RUN_CONFIG} [options.runConfig]
 */
export async function createReferenceLapRunner({
  scene,
  speedConfig = SPEED_PROFILE_CONFIG,
  driverConfig = REFERENCE_DRIVER_CONFIG,
  runConfig = REFERENCE_RUN_CONFIG,
}) {
  const trackData = loadCentreline();
  const track = { lapLength, curvatureAt, halfWidthsAt, pointAt };
  const speedProfile = createSpeedProfile(track, speedConfig);
  const env = await createEnv({
    scene,
    car: runConfig.car,
    profile: 'training',
    timeLimitS: runConfig.envTimeLimitS,
    noProgressWindowS: runConfig.envNoProgressWindowS,
    noProgressMetres: runConfig.envNoProgressMetres,
  });
  const wheelbaseM = dimensions[runConfig.car].wheelbase;
  const driver = createReferenceDriver(track, { wheelbaseM, speedProfile, config: driverConfig });
  const lapProgress = createLapProgress(trackData);
  const termination = createTermination({
    track: { halfWidthsAt },
    config: {
      ...TERMINATION_CONFIG,
      timeLimitS: runConfig.timeLimitS,
      noProgressWindowS: runConfig.noProgressWindowS,
      noProgressMetres: runConfig.noProgressMetres,
      tickSeconds: PHYSICS.timeStepSeconds,
    },
  });
  const obsBuilder = createObsBuilder({ curvatureAt, halfWidthsAt });
  const mapper = createActionMapper();
  let disposed = false;

  function runLap({ start = {}, noise = null, record = false, trace = false } = {}) {
    if (disposed) throw new Error('The reference runner has been disposed');
    let state = env.reset(start);
    const startS = Number.isFinite(start.startS) ? start.startS : 0;
    lapProgress.reset(startS);
    termination.reset();
    mapper.reset();
    let previousAction = [0, 0];
    let progressInfo = lapProgress.update({
      x: state.position.x,
      z: state.position.z,
      headingRad: state.yaw,
      speed: state.localVelocity.forward,
      dt: 0,
    });
    const noiseSource = noise ? createActionNoise(noise) : null;
    const pairs = record ? [] : null;
    const traceSamples = trace ? [] : null;
    let timeS = 0;
    let decisions = 0;
    let topSpeedMps = 0;
    let maxAbsLateralOffsetM = 0;

    if (traceSamples) {
      traceSamples.push({
        s: progressInfo.s,
        distanceM: progressInfo.sMax,
        speedMps: state.localVelocity.forward,
        targetSpeedMps: speedProfile.targetSpeedAt(progressInfo.s),
        curvatureLimitMps: speedProfile.limitSpeedAt(progressInfo.s),
      });
    }

    for (;;) {
      const observation = pairs ? obsBuilder.build(state, progressInfo, previousAction) : null;
      const cleanAction = driver.action({
        x: state.position.x,
        z: state.position.z,
        headingRad: state.yaw,
        speed: state.localVelocity.forward,
        s: progressInfo.s,
      });
      const executedAction = noiseSource ? noiseSource.apply(cleanAction) : cleanAction;
      if (pairs) pairs.push({ observation, action: cleanAction, executedAction });

      const controls = mapper.map(executedAction, { forwardSpeedMps: state.localVelocity.forward });
      const run = env.stepMany(controls, runConfig.decisionTicks);
      state = run.state;
      const dt = run.ticks * PHYSICS.timeStepSeconds;
      timeS += dt;
      decisions += 1;
      previousAction = executedAction;
      progressInfo = lapProgress.update({
        x: state.position.x,
        z: state.position.z,
        headingRad: state.yaw,
        speed: state.localVelocity.forward,
        dt,
      });
      maxAbsLateralOffsetM = Math.max(maxAbsLateralOffsetM, Math.abs(progressInfo.lateralOffset));
      topSpeedMps = Math.max(topSpeedMps, state.localVelocity.forward);
      if (traceSamples) {
        traceSamples.push({
          s: progressInfo.s,
          distanceM: progressInfo.sMax,
          speedMps: state.localVelocity.forward,
          targetSpeedMps: speedProfile.targetSpeedAt(progressInfo.s),
          curvatureLimitMps: speedProfile.limitSpeedAt(progressInfo.s),
        });
      }

      const contractReason = termination.update(state, progressInfo, dt);
      const reason = contractReason ?? (run.terminated || run.truncated ? state.reason : null);
      const common = {
        start: { ...start },
        timeS,
        decisions,
        s: progressInfo.s,
        sMax: progressInfo.sMax,
        x: state.position.x,
        y: state.position.y,
        z: state.position.z,
        speedMps: state.localVelocity.forward,
        topSpeedMps,
        averageSpeedMps: timeS > 0 ? progressInfo.sMax / timeS : 0,
        maxAbsLateralOffsetM,
      };
      if (reason) {
        return {
          ...common,
          finished: false,
          clean: false,
          cause: reason,
          ...(pairs ? { pairs } : {}),
          ...(traceSamples ? { trace: traceSamples } : {}),
        };
      }
      if (progressInfo.sMax >= lapLength) {
        return {
          ...common,
          finished: true,
          clean: true,
          cause: null,
          ...(pairs ? { pairs } : {}),
          ...(traceSamples ? { trace: traceSamples } : {}),
        };
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    env.dispose();
  }

  return Object.freeze({
    runLap,
    dispose,
    track,
    speedProfile,
    speedConfig,
    driverConfig,
    runConfig,
  });
}
