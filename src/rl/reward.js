/**
 * Reward function for the RL interface contract (docs/rl-contract.md).
 *
 * Pure function computed in Node. Every weight and the crash reason set live in
 * one config object with units. The crash penalty is larger than the maximum
 * time and steering penalties over a full 120 s episode (see the contract).
 */
import { TERMINATED_REASONS } from './termination.js';

/** Every reward weight and reason list, with units. */
export const REWARD_CONFIG = Object.freeze({
  /** Reward per metre of new best progress, reward/m. */
  progressScale: 0.01,
  /** Time penalty charged every decision, reward/decision. */
  timePenaltyPerDecision: 0.001,
  /** Penalty per unit of absolute steering change, reward/unit steer. */
  steerChangePenalty: 0.005,
  /** Penalty for a terminal crash/failure, reward/crash. */
  crashPenalty: 25,
  /** Bonus for each lap completed on the transition, reward/lap. */
  lapBonus: 5,
  /** Termination reasons that count as a crash. */
  crashReasons: TERMINATED_REASONS,
});

const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

function actionSteer(action) {
  if (Array.isArray(action)) return finiteOr(action[0], 0);
  if (action && typeof action === 'object') return finiteOr(action.steer, 0);
  return 0;
}

function previousSteer(prevInfo) {
  const action = prevInfo?.action ?? prevInfo?.lastAction;
  if (Array.isArray(action)) return finiteOr(action[0], 0);
  if (action && typeof action === 'object') return finiteOr(action.steer, 0);
  if (Number.isFinite(prevInfo?.lastSteer)) return prevInfo.lastSteer;
  if (Number.isFinite(prevInfo?.steer)) return prevInfo.steer;
  return 0;
}

function progressDeltaM(prevInfo, info) {
  if (Number.isFinite(info?.progress)) return Math.max(0, info.progress);
  if (Number.isFinite(info?.progressDelta)) return Math.max(0, info.progressDelta);
  const previous = finiteOr(prevInfo?.sMax, 0);
  const current = finiteOr(info?.sMax, previous);
  return Math.max(0, current - previous);
}

function completedLaps(prevInfo, info) {
  const previous = finiteOr(prevInfo?.laps, 0);
  const current = finiteOr(info?.laps, previous);
  return Math.max(0, current - previous);
}

/**
 * Builds a reward function bound to a config.
 *
 * @param {typeof REWARD_CONFIG} [config]
 * @returns {{ compute: (prevInfo: object, info: object, action: number[], terminationReason: string | null) => number, config: object }}
 */
export function createReward(config = REWARD_CONFIG) {
  function compute(prevInfo, info, action, terminationReason) {
    const deltaM = progressDeltaM(prevInfo, info);
    const laps = completedLaps(prevInfo, info);
    const steerDelta = Math.abs(actionSteer(action) - previousSteer(prevInfo));
    const reason = terminationReason === undefined ? info?.termination : terminationReason;
    const crashed = config.crashReasons.includes(reason);

    return deltaM * config.progressScale
      - config.timePenaltyPerDecision
      - steerDelta * config.steerChangePenalty
      + laps * config.lapBonus
      - (crashed ? config.crashPenalty : 0);
  }

  return Object.freeze({ compute, config });
}

const defaultReward = createReward();

/** Reward for one decision per docs/rl-contract.md. Returns a finite number. */
export function compute(prevInfo, info, action, terminationReason) {
  return defaultReward.compute(prevInfo, info, action, terminationReason);
}
