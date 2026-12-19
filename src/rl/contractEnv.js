/**
 * One training environment that follows the RL interface contract (docs/rl-contract.md).
 *
 * This is the only place that joins the pieces: the physics environment (env.js), the action mapper,
 * the lap tracker, the observation builder, the reward and the termination rules. The bridge worker
 * calls it and nothing else, so the bridge cannot drift from the contract. Observations, rewards and
 * termination reasons all come from here, in Node.
 *
 *   contract.reset(options, seed)  starts an episode and returns { obs, info }.
 *   contract.step(action)          runs one decision (decisionTicks physics ticks) with the action
 *                                  [steer, throttleBrake] and returns { obs, reward, terminated,
 *                                  truncated, info }. It does not reset: the caller does that.
 *   contract.dispose()             frees the physics world.
 */
import { ACTION_MAPPER_CONFIG, createActionMapper } from './actionMapper.js';
import { CONTRACT_ENV_DEFAULTS, ENV_DEFAULTS, RESET_DEFAULTS } from './defaults.js';
import { createEnv } from './env.js';
import { OBSERVATION_CONFIG, OBSERVATION_SIZE, createObsBuilder } from './obsBuilder.js';
import { REWARD_CONFIG, createReward } from './reward.js';
import { TERMINATION_CONFIG, TERMINATION_REASON, createTermination, isTerminatedReason } from './termination.js';
import { SEGMENT_DONE_REASON } from './trainingSegment.js';
import { curvatureAt, halfWidthsAt, loadCentreline } from '../track/centreline.js';
import { createLapProgress } from '../track/lapProgress.js';

/** Settings of the contract environment. */
export const CONTRACT_ENV_CONFIG = Object.freeze({
  /** Physics ticks that one decision holds the same controls for (docs/rl-contract.md). */
  decisionTicks: 4,
  /** Time step for the first projection of the car onto the centreline after a reset, s. */
  initialProgressDtS: 0,
  /** The action before the first decision: no steering, coasting. */
  initialAction: Object.freeze([0, 0]),
});

/** Number of values in one action: [steer, throttleBrake]. */
export const ACTION_SIZE = 2;

/** Lower and upper bound of every action value, from the action mapper. */
export const ACTION_LOW = Object.freeze([ACTION_MAPPER_CONFIG.steerMin, ACTION_MAPPER_CONFIG.throttleBrakeMin]);
export const ACTION_HIGH = Object.freeze([ACTION_MAPPER_CONFIG.steerMax, ACTION_MAPPER_CONFIG.throttleBrakeMax]);

function progressSample(state, dt) {
  return {
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt,
  };
}

/**
 * @param {object} settings
 * @param {object} settings.scene the loaded track-collision scene
 * @param {'porsche' | 'g63'} [settings.car]
 * @param {number} [settings.seed] sensor seed
 * @param {number} [settings.timeLimitS]
 * @param {number} [settings.noProgressWindowS]
 * @param {number} [settings.noProgressMetres]
 * @param {typeof REWARD_CONFIG} [settings.rewardConfig] the reward weights; the contract's by default
 * @param {((car: { x: number, z: number, headingRad: number, speed: number, s: number }) => number[]) | null} [settings.teacher]
 *   a driver that labels each state: its action goes in info.teacherAction (imitation learning). None by default.
 * @param {boolean} [settings.noProgressIsFailure] true by default (the contract): a no-progress timeout is terminated and
 *   takes the crash penalty, and its reason name stays 'no-progress'. False gives the old free truncation.
 * @param {number | null} [settings.segmentEndS] lap distance at which an episode ends as a success, m; none by default.
 *   A start can carry its own `segmentEndS` (the start sampler does), which then replaces this one for that episode.
 */
export async function createContractEnv(settings) {
  const options = { ...ENV_DEFAULTS, ...settings };
  const { decisionTicks, initialProgressDtS, initialAction } = CONTRACT_ENV_CONFIG;
  const env = await createEnv({
    scene: options.scene,
    car: options.car,
    seed: options.seed,
    timeLimitS: options.timeLimitS,
    noProgressWindowS: options.noProgressWindowS,
    noProgressMetres: options.noProgressMetres,
    profile: 'training',
    progress: 'lap',
  });
  const lapProgress = createLapProgress(loadCentreline());
  const obsBuilder = createObsBuilder({ curvatureAt, halfWidthsAt }, OBSERVATION_CONFIG);
  const noProgressIsFailure = options.noProgressIsFailure ?? CONTRACT_ENV_DEFAULTS.noProgressIsFailure;
  const rewardConfig = options.rewardConfig ?? REWARD_CONFIG;
  const reward = createReward(noProgressIsFailure
    ? { ...rewardConfig, crashReasons: [...rewardConfig.crashReasons, TERMINATION_REASON.noProgress] }
    : rewardConfig);
  const termination = createTermination({
    track: { halfWidthsAt },
    config: {
      ...TERMINATION_CONFIG,
      timeLimitS: options.timeLimitS,
      noProgressWindowS: options.noProgressWindowS,
      noProgressMetres: options.noProgressMetres,
      tickSeconds: env.timeStepSeconds,
    },
  });
  const mapper = createActionMapper();
  const defaultSegmentEndS = options.segmentEndS ?? null;
  const teacher = options.teacher ?? null;
  const teacherInfo = (carState, progressS) => (teacher
    ? { teacherAction: teacher({ x: carState.position.x, z: carState.position.z, headingRad: carState.yaw, speed: carState.localVelocity.forward, s: progressS }) }
    : {});

  let state = null;
  let startS = 0;
  let segmentEndS = defaultSegmentEndS;
  let previous = null;
  let baseSMax = 0;
  let lapTimeS = 0;
  let ended = true;

  function reset(startOptions = {}, seed) {
    const { segmentEndS: startSegmentEndS, ...resetOptions } = startOptions;
    const start = { ...RESET_DEFAULTS, ...resetOptions };
    startS = start.startS;
    segmentEndS = startSegmentEndS ?? defaultSegmentEndS;
    state = env.reset(seed === undefined ? start : { ...start, seed });
    lapProgress.reset(start.startS);
    const projected = lapProgress.update(progressSample(state, initialProgressDtS));
    termination.reset();
    mapper.reset();
    // Progress is counted from where the car stands after settling, so the per-decision progress adds up to sMax.
    baseSMax = projected.sMax;
    previous = { sMax: 0, laps: projected.laps, action: [...initialAction] };
    lapTimeS = 0;
    ended = false;
    return {
      obs: obsBuilder.build(state, projected, initialAction),
      info: { termination: null, progress: 0, sMax: 0, laps: 0, lapTime: 0, surfaces: [...state.surfaces], speedMps: state.localVelocity.forward, ...teacherInfo(state, projected.s) },
    };
  }

  function step(action) {
    if (ended) throw new Error('The episode has ended. Call reset() before step().');
    const controls = mapper.map(action, { forwardSpeedMps: state.localVelocity.forward });
    const run = env.stepMany(controls, decisionTicks);
    state = run.state;
    const dt = run.ticks * env.timeStepSeconds;
    const progressInfo = lapProgress.update(progressSample(state, dt));
    const contractReason = termination.update(state, progressInfo, dt);
    const sMax = progressInfo.sMax - baseSMax;
    const finishedSegment = segmentEndS !== null && startS + sMax >= segmentEndS;
    // A crash or a limit this decision outranks reaching the end of the segment.
    const reason = contractReason ?? (run.terminated || run.truncated ? state.reason : null) ?? (finishedSegment ? SEGMENT_DONE_REASON : null);
    const failedByStalling = noProgressIsFailure && reason === TERMINATION_REASON.noProgress;
    const terminated = run.terminated || isTerminatedReason(contractReason) || failedByStalling;
    const truncated = reason !== null && !terminated;
    ended = reason !== null;

    const rewardInfo = {
      sMax,
      laps: progressInfo.laps,
      progress: progressInfo.progressDelta,
      action: [...action],
    };
    const rewardValue = reward.compute(previous, rewardInfo, action, reason);
    const lapsDone = progressInfo.laps - previous.laps;
    lapTimeS += dt;
    const lapTime = lapTimeS;
    if (lapsDone > 0) lapTimeS = 0;
    previous = rewardInfo;

    return {
      obs: obsBuilder.build(state, progressInfo, action),
      reward: rewardValue,
      terminated,
      truncated,
      info: {
        termination: reason,
        progress: progressInfo.progressDelta,
        sMax: rewardInfo.sMax,
        laps: progressInfo.laps,
        lapTime,
        surfaces: [...state.surfaces],
        // Forward speed at the end of this decision, m/s; the logs use it to tell a stall from a crash.
        speedMps: state.localVelocity.forward,
        ...teacherInfo(state, progressInfo.s),
      },
    };
  }

  function dispose() {
    env.dispose();
  }

  return Object.freeze({
    reset,
    step,
    dispose,
    obsSize: OBSERVATION_SIZE,
  });
}
