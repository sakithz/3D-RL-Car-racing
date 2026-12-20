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
   * (1,014 m, smoothed over 40 m), ending 60 m before the apex of an 18 m radius right-hand corner
   * (s 2181), which is the first braking zone after it.
   */
  kemmel: Object.freeze({ fromS: 1108, toS: 2121, speedMinMps: 15, speedMaxMps: 25 }),
  /**
   * Stage 1 of the widening: from 2,000 m, on the approach to the Les Combes braking zone (the target
   * speed starts falling at about 2,000 m and is 15 m/s at the 18 m radius corner at 2,180 m), through
   * the chicane and the right-hand corner sequence that follows (last corner at about 2,435 m), to
   * 2,600 m, which is 165 m past that corner on the next straight (the bot's speed is 55 m/s there).
   */
  combes: Object.freeze({ fromS: 2000, toS: 2600, speedMinMps: 15, speedMaxMps: 25 }),
  chain2600M: Object.freeze({ fromS: 1108, toS: 2600, speedMinMps: 15, speedMaxMps: 25 }),
  chain4500M: Object.freeze({ fromS: 1108, toS: 4500, speedMinMps: 15, speedMaxMps: 25 }),
  bruxelles3200M: Object.freeze({ fromS: 2500, toS: 3200, speedMinMps: 15, speedMaxMps: 25 }),
  busStop6697M: Object.freeze({ fromS: 6100, toS: 6697.959, speedMinMps: 15, speedMaxMps: 25 }),
  finish6697M: Object.freeze({ fromS: 4000, toS: 6697.959, speedMinMps: 15, speedMaxMps: 25 }),
  standing6697M: Object.freeze({ fromS: 0, toS: 6697.959, speedMinMps: 0, speedMaxMps: 0, entranceOnly: true }),
});
