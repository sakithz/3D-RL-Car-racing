/**
 * Measures the feel of the RL action layer (src/rl/actionMapper.js).
 *
 *   npm run feel:measure
 *
 * Reports:
 *  1. The crude pure-pursuit lap bot's steering request along the whole lap at 20 and 40 m/s
 *     (steering reversals/s, mean and peak absolute change per decision, limiter binds).
 *  2. The same bot driving the training environment through the action layer at 20 and 40 m/s,
 *     stopping on the contract termination rules, with speed reached.
 *  3. Top speed under the training speed cap on the flat test plane (full throttle).
 *  4. Full steering held for 1 s at 40 m/s in 4-tick decisions: does the car stay in control?
 */
import R from '@dimforge/rapier3d-compat';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import dimensions from '../assets/processed/car-measurements.json' with { type: 'json' };
import { ASSET_PATHS, PHYSICS, PROFILES } from '../src/config.js';
import { addPlane } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createWorldOwner } from '../src/physics/worldOwner.js';
import { longitudinal } from '../src/physics/telemetry.js';
import { createEnv } from '../src/rl/env.js';
import { ACTION_MAPPER_CONFIG, createActionMapper } from '../src/rl/actionMapper.js';
import { createTermination } from '../src/rl/termination.js';
import { curvatureAt, halfWidthsAt, lapLength, loadCentreline, pointAt } from '../src/track/centreline.js';
import { createLapProgress } from '../src/track/lapProgress.js';
import { createPurePursuit, LAP_BOT } from './lib/purePursuit.js';

export const FEEL_CONFIG = Object.freeze({
  /** Bot target speeds to measure, m/s. */
  botTargetSpeedsMps: Object.freeze([20, 40]),
  /** The bot drive stops after this distance, m. */
  botDriveDistanceM: 1000,
  /** Upper bound on simulated time for a closed-loop bot run, s. */
  botTimeLimitS: 600,
  /** Time limit passed to the env; the bot loop stops earlier, s. */
  botEnvTimeLimitS: 1e6,
  /** No-progress window passed to the env; contract termination is checked separately, s. */
  botEnvNoProgressWindowS: 1e6,
  /** Decision length in physics ticks (docs/rl-contract.md). */
  decisionTicks: 4,
  /** Top-speed run length on the flat plane, s (short enough to stay on the 1 km plane). */
  topSpeedDurationS: 12,
  /** Window at the end of the top-speed run averaged for steady speed, s. */
  topSpeedWindowS: 1,
  /** Full-steer check: initial speed, m/s. */
  fullSteerSpeedMps: 40,
  /** Full-steer check: duration to hold the steering input, s. */
  fullSteerDurationS: 1,
  /** Full-steer check: throttle values tested with full steering, normalised. */
  fullSteerThrottles: Object.freeze([0, 1]),
  /** Car used for all measurements (matches the training env default). */
  car: 'porsche',
  /** Car forward speed conversion, km/h per m/s. */
  kmhPerMps: ACTION_MAPPER_CONFIG.kmhPerMps,
  /** Steering magnitude plotted in the full-steer trace every few decisions. */
  traceEveryDecisions: 3,
  /** Largest curvature is summarised with its required normalised steering. */
  hairpinWheelAngleScale: LAP_BOT.maxWheelAngleRad,
});

const decisionSeconds = FEEL_CONFIG.decisionTicks * PHYSICS.timeStepSeconds;

async function loadScene() {
  const bytes = await readFile(ASSET_PATHS.processedCollision);
  return (await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    '',
  )).scene;
}

function emptySteeringStats() {
  return {
    reversals: 0,
    previousSign: 0,
    changeSum: 0,
    maxChange: 0,
    limiterBound: 0,
    decisions: 0,
  };
}

function addSteeringSample(stats, requested, previousRequested) {
  const requestedChange = requested - previousRequested;
  const magnitude = Math.abs(requestedChange);
  stats.changeSum += magnitude;
  stats.maxChange = Math.max(stats.maxChange, magnitude);
  if (magnitude > ACTION_MAPPER_CONFIG.steerRateLimitPerDecision + 1e-12) stats.limiterBound += 1;
  const sign = Math.sign(requestedChange);
  if (sign !== 0) {
    if (stats.previousSign !== 0 && sign !== stats.previousSign) stats.reversals += 1;
    stats.previousSign = sign;
  }
  stats.decisions += 1;
}

function summariseSteering(stats, timeS) {
  return {
    decisions: stats.decisions,
    timeS,
    steeringReversals: stats.reversals,
    steeringReversalsPerSecond: timeS > 0 ? stats.reversals / timeS : 0,
    meanAbsSteerChangePerDecision: stats.decisions > 0 ? stats.changeSum / stats.decisions : 0,
    maxAbsSteerChangePerDecision: stats.maxChange,
    limiterBoundDecisions: stats.limiterBound,
  };
}

/** Bot steering request on the centreline over a whole lap at constant speed (no physics). */
function scanBotPath(targetSpeed) {
  const drive = createPurePursuit(
    { pointAt },
    { wheelbaseM: dimensions[FEEL_CONFIG.car].wheelbase, config: LAP_BOT },
  );
  const steps = Math.ceil(lapLength / (targetSpeed * decisionSeconds));
  const stats = emptySteeringStats();
  let previousRequested = 0;
  for (let index = 0; index < steps; index += 1) {
    const s = ((index / steps) * lapLength) % lapLength;
    const pose = pointAt(s);
    const bot = drive(
      { x: pose.x, z: pose.z, headingRad: pose.headingRad, speed: targetSpeed, s },
      targetSpeed,
    );
    addSteeringSample(stats, bot.steering, previousRequested);
    previousRequested = bot.steering;
  }
  const timeS = steps * decisionSeconds;
  return {
    targetSpeedMps: targetSpeed,
    targetSpeedKmh: targetSpeed * FEEL_CONFIG.kmhPerMps,
    lapLengthM: lapLength,
    ...summariseSteering(stats, timeS),
  };
}

/** Closed-loop bot driving the training env through the action mapper and contract termination. */
function driveBotInEnv(env, lapProgress, termination, targetSpeed) {
  const drive = createPurePursuit(
    { pointAt },
    { wheelbaseM: dimensions[FEEL_CONFIG.car].wheelbase, config: LAP_BOT },
  );
  const mapper = createActionMapper();
  let state = env.reset({ startS: 0, speed: targetSpeed });
  lapProgress.reset(0);
  termination.reset();
  let progressInfo = lapProgress.update({
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt: 0,
  });
  const stats = emptySteeringStats();
  let previousRequested = 0;
  let maxSpeedKmh = 0;
  let endedReason = null;
  let decisions = 0;

  while (decisions * decisionSeconds < FEEL_CONFIG.botTimeLimitS) {
    if (progressInfo.sMax >= FEEL_CONFIG.botDriveDistanceM) break;
    const bot = drive(
      {
        x: state.position.x,
        z: state.position.z,
        headingRad: state.yaw,
        speed: state.localVelocity.forward,
        s: progressInfo.s,
      },
      targetSpeed,
    );
    addSteeringSample(stats, bot.steering, previousRequested);
    previousRequested = bot.steering;
    const action = [bot.steering, bot.throttle - bot.brake];
    const controls = mapper.map(action, { forwardSpeedMps: state.localVelocity.forward });
    const run = env.stepMany(controls, FEEL_CONFIG.decisionTicks);
    state = run.state;
    const dt = run.ticks * PHYSICS.timeStepSeconds;
    progressInfo = lapProgress.update({
      x: state.position.x,
      z: state.position.z,
      headingRad: state.yaw,
      speed: state.localVelocity.forward,
      dt,
    });
    const contractReason = termination.update(state, progressInfo, dt);
    endedReason = contractReason ?? (run.terminated || run.truncated ? state.reason : null);
    decisions += 1;
    maxSpeedKmh = Math.max(maxSpeedKmh, state.localVelocity.forward * FEEL_CONFIG.kmhPerMps);
    if (endedReason) break;
  }

  const timeS = decisions * decisionSeconds;
  return {
    targetSpeedMps: targetSpeed,
    targetSpeedKmh: targetSpeed * FEEL_CONFIG.kmhPerMps,
    distanceM: progressInfo.sMax,
    maxSpeedReachedKmh: maxSpeedKmh,
    endedReason,
    ...summariseSteering(stats, timeS),
  };
}

/** Top speed reached under the action layer's training speed cap on the flat plane. */
async function topSpeedUnderCap() {
  await R.init();
  const owner = createWorldOwner(R, { x: 0, y: -PHYSICS.gravity, z: 0 }, { timeStepSeconds: PHYSICS.timeStepSeconds });
  const { world } = owner;
  try {
    const spawn = addPlane(world);
    const sim = createDrivingPhysics(world, FEEL_CONFIG.car, spawn, { ...PROFILES.training });
    const mapper = createActionMapper();
    const ticks = Math.round(FEEL_CONFIG.topSpeedDurationS / PHYSICS.timeStepSeconds);
    const decisions = Math.ceil(ticks / FEEL_CONFIG.decisionTicks);
    const samples = [];
    let throttleCutDecisions = 0;
    for (let decision = 0; decision < decisions; decision += 1) {
      const speedMps = longitudinal(sim.car.body).forward;
      const controls = mapper.map([0, 1], { forwardSpeedMps: speedMps });
      if (controls.throttle === 0) throttleCutDecisions += 1;
      for (let tick = 0; tick < FEEL_CONFIG.decisionTicks; tick += 1) {
        sim.step(controls);
        samples.push({
          timeS: (decision * FEEL_CONFIG.decisionTicks + tick + 1) * PHYSICS.timeStepSeconds,
          kmh: longitudinal(sim.car.body).forward * FEEL_CONFIG.kmhPerMps,
        });
      }
    }
    const maxSpeedKmh = Math.max(...samples.map((sample) => sample.kmh));
    const windowStartS = FEEL_CONFIG.topSpeedDurationS - FEEL_CONFIG.topSpeedWindowS;
    const tail = samples.filter((sample) => sample.timeS >= windowStartS);
    const tailSpeeds = tail.map((sample) => sample.kmh);
    return {
      durationS: FEEL_CONFIG.topSpeedDurationS,
      capKmh: ACTION_MAPPER_CONFIG.maxTrainingSpeedKmh,
      maxSpeedKmh,
      meanSpeedLastWindowKmh: tailSpeeds.reduce((sum, speed) => sum + speed, 0) / tailSpeeds.length,
      minSpeedLastWindowKmh: Math.min(...tailSpeeds),
      maxSpeedLastWindowKmh: Math.max(...tailSpeeds),
      finalSpeedKmh: samples.at(-1).kmh,
      samplesAboveCap: samples.filter(
        (sample) => sample.kmh > ACTION_MAPPER_CONFIG.maxTrainingSpeedKmh,
      ).length,
      decisions: throttleCutDecisions,
    };
  } finally {
    owner.dispose();
  }
}

/** Full steering held for 1 s at 40 m/s, one action held for each 4-tick decision. */
function fullSteerCheck(env, lapProgress, throttle) {
  const mapper = createActionMapper();
  let state = env.reset({ startS: 0, speed: FEEL_CONFIG.fullSteerSpeedMps });
  lapProgress.reset(0);
  const samples = [];
  const decisions = Math.round(FEEL_CONFIG.fullSteerDurationS / decisionSeconds);
  for (let decision = 0; decision < decisions; decision += 1) {
    const controls = mapper.map([1, throttle], { forwardSpeedMps: state.localVelocity.forward });
    const run = env.stepMany(controls, FEEL_CONFIG.decisionTicks);
    state = run.state;
    const progressInfo = lapProgress.update({
      x: state.position.x,
      z: state.position.z,
      headingRad: state.yaw,
      speed: state.localVelocity.forward,
      dt: run.ticks * PHYSICS.timeStepSeconds,
    });
    samples.push({
      decision: decision + 1,
      timeS: (decision + 1) * decisionSeconds,
      steering: controls.steering,
      forwardMps: state.localVelocity.forward,
      lateralMps: state.localVelocity.lateral,
      yawRate: state.yawRate,
      steeringAngleRad: state.steeringAngle,
      lateralOffsetM: progressInfo.lateralOffset,
      headingErrorRad: progressInfo.headingError,
      surfaces: [...state.surfaces],
    });
    if (run.terminated || run.truncated) break;
  }
  const last = samples.at(-1) ?? null;
  return {
    throttle,
    decisions: samples.length,
    last,
    finalState: state,
    trace: samples.filter(
      (sample) => sample.decision % FEEL_CONFIG.traceEveryDecisions === 0 || sample.decision === samples.length,
    ),
  };
}

function hairpinSummary() {
  const centreline = loadCentreline();
  let maxCurvature = 0;
  let atS = 0;
  for (const sample of centreline.samples) {
    if (Math.abs(sample.curvature) > maxCurvature) {
      maxCurvature = Math.abs(sample.curvature);
      atS = sample.s;
    }
  }
  const wheelbaseM = dimensions[FEEL_CONFIG.car].wheelbase;
  const requiredSteeringAngleRad = Math.atan(wheelbaseM * maxCurvature);
  const normalisedSteering = Math.min(1, requiredSteeringAngleRad / FEEL_CONFIG.hairpinWheelAngleScale);
  const fullSweepDecisions = Math.ceil((2 * normalisedSteering) / ACTION_MAPPER_CONFIG.steerRateLimitPerDecision);
  return {
    maxAbsCurvaturePerM: maxCurvature,
    tightestRadiusM: 1 / maxCurvature,
    atS: atS,
    requiredSteeringAngleRad,
    requiredNormalisedSteering: normalisedSteering,
    fullLeftToFullRightDecisionsAtLimit: fullSweepDecisions,
    fullLeftToFullRightSecondsAtLimit: fullSweepDecisions * decisionSeconds,
    maxCurvatureSamplesAhead: [10, 20, 40, 80, 160, 300].map((distance) => Math.abs(curvatureAt(atS + distance))),
    halfWidthAtTightestM: halfWidthsAt(atS),
  };
}

async function main() {
  const scene = await loadScene();
  const env = await createEnv({
    scene,
    car: FEEL_CONFIG.car,
    timeLimitS: FEEL_CONFIG.botEnvTimeLimitS,
    noProgressWindowS: FEEL_CONFIG.botEnvNoProgressWindowS,
  });
  const lapProgress = createLapProgress(loadCentreline());
  const termination = createTermination({ track: { halfWidthsAt } });
  const results = {
    rateLimit: {
      steerRateLimitPerDecision: ACTION_MAPPER_CONFIG.steerRateLimitPerDecision,
      steerRateLimitDegPerS: ACTION_MAPPER_CONFIG.steerRateLimitDegPerS,
      maxTrainingSpeedKmh: ACTION_MAPPER_CONFIG.maxTrainingSpeedKmh,
    },
    hairpin: hairpinSummary(),
    botPathScan: [],
    botEnvDrive: [],
  };
  try {
    for (const targetSpeed of FEEL_CONFIG.botTargetSpeedsMps) {
      results.botPathScan.push(scanBotPath(targetSpeed));
    }
    for (const targetSpeed of FEEL_CONFIG.botTargetSpeedsMps) {
      results.botEnvDrive.push(driveBotInEnv(env, lapProgress, termination, targetSpeed));
    }
    results.topSpeedUnderCap = await topSpeedUnderCap();
    results.fullSteer = FEEL_CONFIG.fullSteerThrottles.map((throttle) =>
      fullSteerCheck(env, lapProgress, throttle));
  } finally {
    env.dispose();
  }
  console.log(JSON.stringify(results, null, 2));
}

await main();
