/**
 * Defaults for the headless training environment (src/rl/env.js). Every number the environment uses
 * is named here, so nothing is a magic number in the code that reads it.
 */

/** Settings for createEnv(config). */
export const ENV_DEFAULTS = Object.freeze({
  /** A key of PROFILES in src/config.js. Training is the only profile that makes sense headless. */
  profile: 'training',
  /** The car to drive: 'porsche' or 'g63'. */
  car: 'porsche',
  /** Seed for the sensor model. It has no effect on the state, which has no sensor noise. */
  seed: 1,
  /** Episode ends (truncated) after this much simulated time, in seconds. */
  timeLimitS: 120,
  /** Episode ends (truncated) when no new best progress of noProgressMetres is made in this many seconds. */
  noProgressWindowS: 5,
  /** The progress gain that counts as a new best, in metres. */
  noProgressMetres: 1,
  /** Progress source: 'lap' (lap progress on the centreline) or 'distance' (distance travelled). */
  progress: 'lap',
});

/** Defaults of the contract environment (src/rl/contractEnv.js), on top of ENV_DEFAULTS. */
export const CONTRACT_ENV_DEFAULTS = Object.freeze({
  /**
   * A no-progress timeout is a terminated episode that takes the crash penalty (its reason stays 'no-progress').
   * A stall must never cost less than a crash. False restores the first contract, where it was a free truncation.
   */
  noProgressIsFailure: true,
});

/** Defaults for env.reset(options). Each one places the car the same as a fresh world would. */
export const RESET_DEFAULTS = Object.freeze({
  /** Distance along the lap from the start line, in metres. Wraps at the lap length. */
  startS: 0,
  /** Sideways offset from the centreline, in metres. Positive is left. */
  lateralOffset: 0,
  /** Added to the track heading, in radians. Positive turns left. */
  headingOffset: 0,
  /** Speed along the car's heading at the start, in metres per second. Negative is reverse. */
  speed: 0,
});

/** Controls accepted by env.step(). Values outside these ranges are rejected. */
export const CONTROL_LIMITS = Object.freeze({
  steering: [-1, 1],
  throttle: [-1, 1],
  brake: [0, 1],
});

/** The ray that finds the road under a start pose: it starts this far above and reaches this far below. */
export const START_PROBE = Object.freeze({
  aboveM: 10,
  belowM: 20,
});
