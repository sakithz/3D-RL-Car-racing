/**
 * Reference driver action policy: curvature-aware target speed plus pure-pursuit steering.
 *
 * The output is always a contract action [steer, throttleBrake] in [-1, 1], so a
 * caller must send it through src/rl/actionMapper.js rather than using raw pedals.
 */
import { LAP_BOT, createPurePursuit } from './purePursuit.js';

export const REFERENCE_DRIVER_CONFIG = Object.freeze({
  ...LAP_BOT,
  /** Contract action throttle per m/s below the speed profile target. */
  throttleGainPerMs: 0.5,
  /** Contract action brake per m/s above the speed profile target. */
  brakeGainPerMs: 0.8,
  /** Overspeed tolerated before the brake is applied, m/s. */
  brakeDeadbandMs: 0.1,
});

/**
 * @param {{ pointAt: (s: number) => { x: number, z: number } }} track
 * @param {object} options
 * @param {number} options.wheelbaseM
 * @param {{ targetSpeedAt: (s: number) => number }} options.speedProfile
 * @param {typeof REFERENCE_DRIVER_CONFIG} [options.config]
 */
export function createReferenceDriver(track, { wheelbaseM, speedProfile, config = REFERENCE_DRIVER_CONFIG }) {
  const pursuit = createPurePursuit(track, { wheelbaseM, config });
  return Object.freeze({
    config,
    /**
     * @param {{ x: number, z: number, headingRad: number, speed: number, s: number }} car
     * @returns {[number, number]} contract action [steer, throttleBrake]
     */
    action(car) {
      const targetSpeed = speedProfile.targetSpeedAt(car.s);
      const controls = pursuit(car, targetSpeed);
      return [controls.steering, controls.throttle - controls.brake];
    },
  });
}
