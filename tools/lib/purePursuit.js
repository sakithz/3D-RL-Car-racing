/** Pure-pursuit driver: aims at a point ahead on the centreline and holds a target speed. */
export const LAP_BOT = Object.freeze({
  /** Look-ahead distance is speed times this, clamped to the range below. */
  lookAheadS: 0.55,
  minLookAheadM: 7,
  maxLookAheadM: 30,
  /** Wheel angle (rad) at steering = 1 in training mode (src/physics/vehicle.js). */
  maxWheelAngleRad: 0.54,
  /** Pedal per m/s of speed error. */
  throttleGainPerMs: 0.35,
  brakeGainPerMs: 0.15,
  /** Overspeed (m/s) tolerated before the brake is touched. */
  brakeDeadbandMs: 1,
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * @param {{ pointAt: (s: number) => { x: number, z: number } }} track
 * @param {{ wheelbaseM: number, config: typeof LAP_BOT }} options
 * @returns {(car: { x: number, z: number, headingRad: number, speed: number, s: number }, targetSpeed: number)
 *   => { steering: number, throttle: number, brake: number }} controls for physics.step
 */
export function createPurePursuit(track, { wheelbaseM, config }) {
  return ({ x, z, headingRad, speed, s }, targetSpeed) => {
    const lookAhead = clamp(Math.abs(speed) * config.lookAheadS, config.minLookAheadM, config.maxLookAheadM);
    const target = track.pointAt(s + lookAhead);
    const bearing = Math.atan2(target.x - x, target.z - z) - headingRad;
    const range = Math.max(Math.hypot(target.x - x, target.z - z), Number.EPSILON);
    const leftWheelAngle = Math.atan((2 * wheelbaseM * Math.sin(bearing)) / range);
    const error = targetSpeed - speed;
    return {
      // physics.step takes positive steering as a right turn.
      steering: clamp(-leftWheelAngle / config.maxWheelAngleRad, -1, 1),
      throttle: clamp(error * config.throttleGainPerMs, 0, 1),
      brake: clamp((-error - config.brakeDeadbandMs) * config.brakeGainPerMs, 0, 1),
    };
  };
}
