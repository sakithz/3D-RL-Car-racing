const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Engine bus gain: quieter on lift-off, full on throttle, linear in between. */
export function throttleGain(throttle, mix) {
  const t = clamp01(throttle / mix.onThrottleLevel);
  return mix.liftOffGain + (mix.onThrottleGain - mix.liftOffGain) * t;
}

/**
 * True when the throttle drops sharply at high RPM, so the turbo blows off.
 * @param {number} previousThrottle
 * @param {number} throttle
 * @param {number} rpm
 */
export function isBlowoff(previousThrottle, throttle, rpm, mix) {
  return rpm >= mix.blowoffRpm && previousThrottle - throttle >= mix.blowoffThrottleDrop;
}

/** Tracks time since the last blow-off so one lift does not replay it. */
export function blowoffCooldown(elapsedSec, lastSec, mix) {
  return elapsedSec - lastSec >= mix.blowoffCooldownSec;
}
