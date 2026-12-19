/**
 * The speed-profile lap bot as a teacher for imitation: given the car's state it returns the contract action
 * [steer, throttleBrake] the bot would take. It reads the same track data as the environment (centreline,
 * curvature, road widths), not the 19 observations, so it is a better driver than any policy of those
 * observations alone and can label the states a learner visits (DAgger).
 */
import { curvatureAt, halfWidthsAt, lapLength, pointAt } from '../../src/track/centreline.js';
import dimensions from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { REFERENCE_DRIVER_CONFIG, createReferenceDriver } from './referenceDriver.js';
import { SPEED_PROFILE_CONFIG, createSpeedProfile } from './speedProfile.js';

/**
 * @param {object} options
 * @param {string} options.car 'porsche' or 'g63'
 * @param {typeof SPEED_PROFILE_CONFIG} [options.speedConfig]
 * @param {typeof REFERENCE_DRIVER_CONFIG} [options.driverConfig]
 * @returns {(car: { x: number, z: number, headingRad: number, speed: number, s: number }) => [number, number]}
 */
export function createReferenceTeacher({ car, speedConfig = SPEED_PROFILE_CONFIG, driverConfig = REFERENCE_DRIVER_CONFIG }) {
  const track = { lapLength, curvatureAt, halfWidthsAt, pointAt };
  const speedProfile = createSpeedProfile(track, speedConfig);
  const driver = createReferenceDriver(track, { wheelbaseM: dimensions[car].wheelbase, speedProfile, config: driverConfig });
  return (sample) => driver.action(sample);
}
