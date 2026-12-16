/**
 * Termination and truncation rules for the RL interface contract
 * (docs/rl-contract.md).
 *
 * Every reason has a name that goes into info.termination. Terminated reasons
 * take precedence over truncated reasons. No Three.js or DOM.
 */
import { halfWidthsAt } from '../track/centreline.js';

/** Reason names. */
export const TERMINATION_REASON = Object.freeze({
  leftRoad: 'left-road',
  wallHit: 'wall-hit',
  flipped: 'flipped',
  wrongWay: 'wrong-way',
  timeLimit: 'time-limit',
  noProgress: 'no-progress',
});

/** Reasons reported with terminated = true. */
export const TERMINATED_REASONS = Object.freeze([
  TERMINATION_REASON.leftRoad,
  TERMINATION_REASON.wallHit,
  TERMINATION_REASON.flipped,
  TERMINATION_REASON.wrongWay,
]);

/** Reasons reported with truncated = true. */
export const TRUNCATED_REASONS = Object.freeze([
  TERMINATION_REASON.timeLimit,
  TERMINATION_REASON.noProgress,
]);

/** Every number used by the termination rules, with units. */
export const TERMINATION_CONFIG = Object.freeze({
  /** All wheels beyond the road edge by this margin counts as left-road, m. */
  offRoadMarginM: 0.5,
  /** Distance from body centre to front/rear axle, m (default Porsche; env may override). */
  wheelHalfBaseM: 1.226,
  /** Distance from body centre to left/right wheel centre, m (default Porsche; env may override). */
  wheelHalfTrackM: 0.804,
  /** Wrong-way must persist for more than this time, s. */
  wrongWayThresholdS: 1.0,
  /** Episode time limit, s. */
  timeLimitS: 120,
  /** No-progress timeout window, s. */
  noProgressWindowS: 5.0,
  /** New best progress needed to reset the no-progress window, m. */
  noProgressMetres: 1.0,
  /** Physics tick length, s. */
  tickSeconds: 1 / 60,
  /** Tolerance for accumulated-time comparisons, s. */
  timeEpsilonS: 1e-9,
});

/** True when a reason name is a terminated (car failure) reason. */
export function isTerminatedReason(reason) {
  return TERMINATED_REASONS.includes(reason);
}

/** True when a reason name is a truncated (limit) reason. */
export function isTruncatedReason(reason) {
  return TRUNCATED_REASONS.includes(reason);
}

const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/** Track lateral offsets (left positive, metres) of the 4 wheel contact points. */
export function wheelLateralOffsets(progressInfo, config = TERMINATION_CONFIG) {
  const offset = finiteOr(progressInfo?.lateralOffset, 0);
  const headingError = finiteOr(progressInfo?.headingError, 0);
  const sin = Math.sin(headingError);
  const cos = Math.cos(headingError);
  const offsets = [];
  for (const forwardSign of [-1, 1]) {
    for (const sideSign of [-1, 1]) {
      const forward = forwardSign * config.wheelHalfBaseM;
      const side = sideSign * config.wheelHalfTrackM;
      offsets.push(offset + forward * sin + side * cos);
    }
  }
  return offsets;
}

/**
 * Builds a stateful termination evaluator for one episode.
 *
 * @param {object} [deps]
 * @param {{ halfWidthsAt: (s: number) => { left: number, right: number } }} [deps.track]
 * @param {typeof TERMINATION_CONFIG} [deps.config]
 * @returns {{ reset: () => void, update: (state: object, progressInfo: object, dt?: number) => string | null, config: object }}
 */
export function createTermination({ track, config = TERMINATION_CONFIG } = {}) {
  const road = track ?? { halfWidthsAt };
  let elapsedS = 0;
  let wrongWayS = 0;
  let bestProgressM = 0;
  let sinceProgressS = 0;

  function reset() {
    elapsedS = 0;
    wrongWayS = 0;
    bestProgressM = 0;
    sinceProgressS = 0;
  }

  function leftRoad(state, progressInfo) {
    if (state.isLost) return true;
    const s = finiteOr(progressInfo?.s, 0);
    const widths = road.halfWidthsAt(s);
    const leftLimit = finiteOr(widths.left, 0) + config.offRoadMarginM;
    const rightLimit = finiteOr(widths.right, 0) + config.offRoadMarginM;
    const wheelOffsets = wheelLateralOffsets(progressInfo, config);
    const allBeyondLeft = wheelOffsets.every((lateral) => lateral > leftLimit);
    const allBeyondRight = wheelOffsets.every((lateral) => lateral < -rightLimit);
    return allBeyondLeft || allBeyondRight;
  }

  function update(state, progressInfo, dt = config.tickSeconds) {
    elapsedS += dt;

    const wrongWayNow = Boolean(progressInfo?.wrongWay);
    wrongWayS = wrongWayNow ? wrongWayS + dt : 0;

    const progressM = finiteOr(progressInfo?.sMax, finiteOr(state?.progressM, bestProgressM));
    if (progressM >= bestProgressM + config.noProgressMetres) {
      bestProgressM = progressM;
      sinceProgressS = 0;
    } else {
      sinceProgressS += dt;
    }

    if (leftRoad(state, progressInfo)) return TERMINATION_REASON.leftRoad;
    if (state.wallHit) return TERMINATION_REASON.wallHit;
    if (state.flipped) return TERMINATION_REASON.flipped;
    if (wrongWayS > config.wrongWayThresholdS) return TERMINATION_REASON.wrongWay;
    if (elapsedS + config.timeEpsilonS >= config.timeLimitS) return TERMINATION_REASON.timeLimit;
    if (sinceProgressS + config.timeEpsilonS >= config.noProgressWindowS) return TERMINATION_REASON.noProgress;
    return null;
  }

  return Object.freeze({ reset, update, config });
}
