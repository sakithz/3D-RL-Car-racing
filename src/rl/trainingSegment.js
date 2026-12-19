/**
 * Stretches of the lap that training can be limited to. A segment sets where episodes start and
 * where they end: an episode that reaches `toS` ends as a success (reason SEGMENT_DONE_REASON), not a crash.
 *
 * Chosen from the centreline curvature with `npm run track:segments`.
 */

/** The reason of an episode that reached the end of its segment. It is a truncation: no crash penalty. */
export const SEGMENT_DONE_REASON = 'segmentDone';

/** Named segments. Distances are lap distance from the start line, in metres; speeds in m/s. */
export const TRAINING_SEGMENTS = Object.freeze({
  /**
   * The Kemmel straight into Les Combes: the longest stretch of the lap with a radius above 250 m
   * (1,014 m, smoothed over 40 m), ending 50 m before the apex of an 18 m radius right-hand corner
   * (s 2181), which is the first braking zone after it.
   */
  kemmel: Object.freeze({ fromS: 1108, toS: 2121, speedMinMps: 15, speedMaxMps: 25 }),
});
