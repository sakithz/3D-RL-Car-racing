/**
 * Burnout trigger. A burnout is held throttle with the car braked or handbraked at (nearly) a
 * standstill. Pure function, so the rule can be tested without a browser.
 */
export const BURNOUT = Object.freeze({
  /** Throttle needed before the burnout starts (0 to 1). */
  minThrottle: 0.5,
  /** Above this road speed (km/h) the car is moving and there is no burnout. */
  maxSpeedKmh: 15,
  /** Speed (km/h) at which the burnout is at full strength; slower is stronger. */
  fullStrengthKmh: 3,
});

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/**
 * @param {{ speedKmh: number, throttle: number, brake: number, handbrake: boolean }} input
 * @returns {number} burnout strength from 0 (none) to 1 (full smoke and marks)
 */
export function burnoutLevel({ speedKmh, throttle, brake, handbrake }) {
  const speed = Math.abs(speedKmh);
  const held = handbrake || brake > 0;
  if (!held || throttle < BURNOUT.minThrottle || speed > BURNOUT.maxSpeedKmh) return 0;
  const throttleStrength = clamp01((throttle - BURNOUT.minThrottle) / (1 - BURNOUT.minThrottle));
  const speedStrength = clamp01(1 - (speed - BURNOUT.fullStrengthKmh) / (BURNOUT.maxSpeedKmh - BURNOUT.fullStrengthKmh));
  return clamp01(0.5 + 0.5 * throttleStrength) * speedStrength;
}
