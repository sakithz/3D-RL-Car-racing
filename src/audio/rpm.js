/** Index of the gear for a speed, given the speed at which each gear ends (km/h). */
export function gearFor(speedKmh, gearTopKmh) {
  const speed = Math.abs(speedKmh);
  const index = gearTopKmh.findIndex((top) => speed < top);
  return index === -1 ? gearTopKmh.length : index + 1;
}

/**
 * Simple engine speed estimate for the sound, from road speed and throttle.
 * Within a gear the RPM rises from the gear's bottom speed to its top. In first gear, throttle
 * revs the engine up while stopped.
 * @param {number} speedKmh
 * @param {number} throttle 0 to 1
 * @param {{ idleRpm: number, redlineRpm: number, gearTopKmh: number[], firstGearRevShare: number, shiftPointShare: number }} gearing
 */
export function estimateRpm(speedKmh, throttle, gearing) {
  const { idleRpm, redlineRpm, gearTopKmh, firstGearRevShare, shiftPointShare } = gearing;
  const speed = Math.abs(speedKmh);
  const gear = gearFor(speed, gearTopKmh);
  const bottom = gear === 1 ? 0 : gearTopKmh[gear - 2];
  const top = gearTopKmh[Math.min(gear, gearTopKmh.length) - 1];
  const fraction = Math.min(1, Math.max(0, (speed - bottom) / (top - bottom)));
  const pedal = Math.min(1, Math.max(0, throttle));
  if (gear === 1) {
    const revved = Math.max(fraction, pedal * firstGearRevShare);
    return idleRpm + revved * (redlineRpm - idleRpm);
  }
  const shiftRpm = idleRpm + (redlineRpm - idleRpm) * shiftPointShare;
  return shiftRpm + fraction * (redlineRpm - shiftRpm);
}

