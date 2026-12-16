/**
 * Pure snapshot builder for the debug side panel. Turns one decision's state,
 * observation, action and reward into labelled rows. No DOM, no Three.js.
 */
import { OBSERVATION_NAMES } from '../rl/obsBuilder.js';

/** Formatting and snapshot defaults. */
export const DEBUG_SNAPSHOT_CONFIG = Object.freeze({
  /** Decimal places for observation values in the panel. */
  observationDecimals: 4,
  /** Decimal places for action values in the panel. */
  actionDecimals: 3,
  /** Decimal places for reward values in the panel. */
  rewardDecimals: 4,
  /** Decimal places for distance values in the panel, m. */
  distanceDecimals: 2,
  /** Values shown before the first decision. */
  zeroAction: Object.freeze([0, 0]),
  /** Reason shown while an episode is still running. */
  noTerminationReason: '—',
});

const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/**
 * Pairs an observation vector with its contract names, in vector order.
 *
 * @param {number[]} observation length-19 vector from obsBuilder.build
 * @param {readonly string[]} [names]
 * @returns {{ index: number, name: string, value: number }[]}
 */
export function observationRows(observation, names = OBSERVATION_NAMES) {
  if (!Array.isArray(observation) || observation.length !== names.length) {
    throw new RangeError(`Observation must have ${names.length} values, got ${Array.isArray(observation) ? observation.length : typeof observation}`);
  }
  return names.map((name, index) => ({ index, name, value: finiteOr(observation[index], 0) }));
}

/** Formats a number with fixed decimals and normalises -0 to 0. */
export function formatNumber(value, decimals) {
  const rounded = Number(finiteOr(value, 0).toFixed(decimals));
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(decimals);
}

function normaliseAction(action, fallback) {
  if (!Array.isArray(action) || action.length < 2) return [...fallback];
  return [finiteOr(action[0], 0), finiteOr(action[1], 0)];
}

/**
 * @param {object} args
 * @param {number[]} args.observation length-19 observation from src/rl/obsBuilder.js
 * @param {number[]} [args.lastAction] action of the decision just completed (or zero before the first)
 * @param {number} [args.reward] reward for the decision just completed
 * @param {number} [args.totalReward] sum of rewards so far this episode
 * @param {string | null} [args.terminationReason] termination reason on episode end, else null
 * @param {object} [args.progressInfo] output of lapProgress.update()
 * @param {number} [args.decisionIndex] decisions completed since episode reset
 * @param {typeof DEBUG_SNAPSHOT_CONFIG} [config]
 */
export function buildDebugSnapshot({
  observation,
  lastAction,
  reward = 0,
  totalReward = 0,
  terminationReason = null,
  progressInfo = {},
  decisionIndex = 0,
}, config = DEBUG_SNAPSHOT_CONFIG) {
  const action = normaliseAction(lastAction, config.zeroAction);
  const rows = observationRows(observation);
  return {
    decisionIndex,
    observation: rows.map((row) => row.value),
    observationRows: rows,
    lastAction: action,
    lastActionText: `[${formatNumber(action[0], config.actionDecimals)}, ${formatNumber(action[1], config.actionDecimals)}]`,
    reward: finiteOr(reward, 0),
    rewardText: formatNumber(reward, config.rewardDecimals),
    totalReward: finiteOr(totalReward, 0),
    terminationReason: terminationReason ?? null,
    terminationText: terminationReason ?? config.noTerminationReason,
    progress: {
      s: finiteOr(progressInfo?.s, 0),
      sMax: finiteOr(progressInfo?.sMax, 0),
      laps: finiteOr(progressInfo?.laps, 0),
      wrongWay: Boolean(progressInfo?.wrongWay),
    },
    progressText: {
      s: `${formatNumber(progressInfo?.s, config.distanceDecimals)} m`,
      sMax: `${formatNumber(progressInfo?.sMax, config.distanceDecimals)} m`,
      laps: String(Math.trunc(finiteOr(progressInfo?.laps, 0))),
      wrongWay: progressInfo?.wrongWay ? 'YES' : 'no',
    },
  };
}
