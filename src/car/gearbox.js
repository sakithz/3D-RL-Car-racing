/**
 * Fallback gauge estimates for callers without a physics powertrain. Engine speed (RPM) is worked out
 * from road speed and gear, so the dials move with the car. It does not feed back
 * into the physics.
 */

export const ENGINE = Object.freeze({
  idleRpm: 900,
  shiftRpm: 3200,
  redlineRpm: 7200,
});

/** Speed (km/h) at which each gear hands over to the next. Sixth gear runs to the top of the scale. */
export const GEAR_TOP_KMH = Object.freeze([60, 105, 150, 195, 240, 300]);

/** Dial scale limits used by the HUD. */
export const DIAL = Object.freeze({ maxSpeedKmh: 300, maxRpm: 8000 });

/**
 * Engine speed while revving in place: accelerator and brake held together with the car stopped.
 * The car stays put, but the engine climbs towards the redline with the throttle.
 * @param {number} throttle 0 to 1
 */
export function revRpm(throttle) {
  const pedal = Math.min(1, Math.max(0, throttle));
  return ENGINE.idleRpm + pedal * 0.95 * (ENGINE.redlineRpm - ENGINE.idleRpm);
}

export function gearFor(speedKmh) {
  const speed = Math.abs(speedKmh);
  const index = GEAR_TOP_KMH.findIndex((top) => speed < top);
  return index === -1 ? GEAR_TOP_KMH.length : index + 1;
}

/**
 * Engine speed for a road speed. Within a gear the RPM rises with speed from the shift
 * point to the redline. Pressing the throttle while stopped revs the engine up.
 * @param {number} speedKmh
 * @param {number} [throttle] 0 to 1
 */
export function engineRpm(speedKmh, throttle = 0) {
  const speed = Math.abs(speedKmh);
  const gear = gearFor(speed);
  const bottom = gear === 1 ? 0 : GEAR_TOP_KMH[gear - 2];
  const top = GEAR_TOP_KMH[gear - 1];
  const fraction = Math.min(1, Math.max(0, (speed - bottom) / (top - bottom)));
  if (gear === 1) {
    const revved = Math.max(fraction, Math.min(1, Math.max(0, throttle)) * 0.45);
    return ENGINE.idleRpm + revved * (ENGINE.redlineRpm - ENGINE.idleRpm);
  }
  return ENGINE.shiftRpm + fraction * (ENGINE.redlineRpm - ENGINE.shiftRpm);
}
