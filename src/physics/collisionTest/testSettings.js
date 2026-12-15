/**
 * Numbers used by the collision tests. Lengths are metres, speeds metres per second.
 * Kept in one place so the Node tests and the browser page run identical checks.
 */

export const DROP_TEST = Object.freeze({
  /** Height above the road the object is released from. */
  dropHeight: 3,
  durationSeconds: 6,
  ball: Object.freeze({
    radius: 0.3,
    /** Very high, so a ball stops on a slope instead of rolling away. A test fixture, not realism. */
    angularDamping: 300,
  }),
  box: Object.freeze({ halfExtent: 0.25 }),
  friction: 1,
  /** The object centre may not go below the road surface by more than this. */
  penetrationTolerance: 0.1,
  /** At the end the object must be slower than this to count as resting. */
  restSpeed: 0.1,
  /** At the end the object must be within this horizontal distance of where it was dropped. */
  maxDrift: 2,
});

export const DROP_POINTS = Object.freeze({
  /** Triangles smaller than this are ignored when snapping points to the road. */
  minTriangleArea: 4,
  /** Two drop points closer than this are merged, so objects never touch each other. */
  minSpacing: 3,
});

export const FAST_TEST = Object.freeze({
  speed: 80,
  boxHalfExtent: 0.15,
  /** Distance travelled before and after a join. Short, so the road does not curve away. */
  runUp: 12,
  runOut: 12,
  /** Joins shorter than this are not road-wide seams and are skipped. */
  minJoinLength: 4,
  /** How many joins are tested, spread around the lap. */
  joinCount: 12,
  /** Same rule as the drop test: centre below the surface by more than this is tunnelling. */
  penetrationTolerance: 0.1,
  /**
   * Friction is zero, so only a collision can slow the box. Falling below this
   * share of its launch speed means it hit something such as a step in the road.
   * Climbing a steep grade costs a few percent, which this leaves room for.
   */
  struckSpeedFraction: 0.8,
  /** Smaller step used to check whether a finer step fixes tunnelling. */
  fineTimeStepDivisor: 2,
});

/** Off-road tests: drops on grass and gravel, and fast runs over flat grass. Metres and m/s. */
export const OFFROAD_TEST = Object.freeze({
  dropsPerSurface: 12,
  minSpacing: 6,
  runCount: 6,
  /** Half the run-up length, measured to check the ground is flat (m). */
  runHalfLength: 12,
  /** Largest height difference over the run for it to count as flat (m). */
  maxRunRise: 2,
  /** Speed of the fast off-road runs (m/s). */
  speed: 60,
});
