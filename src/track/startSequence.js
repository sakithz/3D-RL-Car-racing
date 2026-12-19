/**
 * Formula 1 style start-light sequence.
 *
 * The red lights come on one by one, hold for a moment, then all turn green.
 * The car is locked while the lights are red and released on green. The green
 * lights stay on for a short while and then switch off.
 *
 * Plain JavaScript with no DOM or Three.js imports, so tests can drive it.
 */

export const START_LIGHT_COUNT = 5;

export const START_TIMING = Object.freeze({
  /** Seconds between each red light coming on. */
  redInterval: 0.65,
  /** How long all five red lights stay on before green. */
  holdRed: 1.0,
  /** How long the green lights stay on before switching off. */
  greenHold: 2.0,
});

/**
 * @param {{ lights?: number, redInterval?: number, holdRed?: number, greenHold?: number }} [options]
 */
export function createStartSequence({
  lights = START_LIGHT_COUNT,
  redInterval = START_TIMING.redInterval,
  holdRed = START_TIMING.holdRed,
  greenHold = START_TIMING.greenHold,
} = {}) {
  // The first light is on at t=0; the rest follow every redInterval.
  const redEnd = (lights - 1) * redInterval;
  const greenStart = redEnd + holdRed;
  const greenEnd = greenStart + greenHold;
  let elapsed = 0;

  function snapshot() {
    if (elapsed < redEnd) {
      return { phase: 'red', lit: Math.min(lights, Math.floor(elapsed / redInterval) + 1), locked: true };
    }
    if (elapsed < greenStart) return { phase: 'red', lit: lights, locked: true };
    if (elapsed < greenEnd) return { phase: 'green', lit: lights, locked: false };
    return { phase: 'done', lit: 0, locked: false };
  }

  return {
    /** Advance by a frame delta in seconds. */
    update(dt) {
      if (dt > 0) elapsed += dt;
      return snapshot();
    },
    /** Ends the sequence at once: lights off, car released. For a run that does not start on the grid. */
    finish() {
      elapsed = Math.max(elapsed, greenEnd);
      return snapshot();
    },
    /** Current lights and whether the car is still held. */
    get state() {
      return snapshot();
    },
    /** Seconds since the sequence began. */
    get elapsed() {
      return elapsed;
    },
  };
}
