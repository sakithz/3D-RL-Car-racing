/**
 * Truncation: an episode that ends because of a limit, not because the car did something terminal.
 * Terminal events (off-map, rollover) come from the physics; this rule only covers the two limits:
 *
 *  - time limit: the episode has run for timeLimitS of simulated time.
 *  - no progress: no new best progress of noProgressMetres in noProgressWindowS of simulated time.
 *
 * Counts are whole physics ticks, so the limits are exact and do not drift with rounding.
 */

export const TRUNCATION_REASON = Object.freeze({
  timeLimit: 'time-limit',
  noProgress: 'no-progress',
});

/**
 * @param {object} limits
 * @param {number} limits.timeLimitS
 * @param {number} limits.noProgressWindowS
 * @param {number} limits.noProgressMetres
 * @param {number} limits.tickSeconds the physics step (s)
 */
export function createTruncation({ timeLimitS, noProgressWindowS, noProgressMetres, tickSeconds }) {
  const timeLimitTicks = Math.round(timeLimitS / tickSeconds);
  const windowTicks = Math.round(noProgressWindowS / tickSeconds);
  let bestM = 0;
  let lastGainTick = 0;
  return {
    /** Starts a new episode. */
    reset() {
      bestM = 0;
      lastGainTick = 0;
    },
    /**
     * @param {{ ticks: number, progressM: number }} now ticks since reset and progress so far (m)
     * @returns {string | null} the truncation reason, or null if the episode goes on
     */
    update({ ticks, progressM }) {
      if (ticks >= timeLimitTicks) return TRUNCATION_REASON.timeLimit;
      if (progressM >= bestM + noProgressMetres) {
        bestM = progressM;
        lastGainTick = ticks;
      } else if (ticks - lastGainTick >= windowTicks) {
        return TRUNCATION_REASON.noProgress;
      }
      return null;
    },
  };
}
