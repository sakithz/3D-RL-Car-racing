import { gearFor } from './gearbox.js';
import { EXHAUST_PORTS } from './smokeProfile.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Exhaust backfire flames for each car. Sizes are diameters in metres, lives
 * are seconds. The Porsche spits a tighter, blue-cored flame from its twin
 * rear tips; the G63 throws a bigger, warmer burst from its side exits.
 */
export const FLAME_PROFILES = Object.freeze({
  porsche: Object.freeze({
    color: Object.freeze([1.0, 0.42, 0.1]),
    coreColor: Object.freeze([0.6, 0.8, 1.0]),
    endColor: Object.freeze([0.8, 0.12, 0.02]),
    opacity: 0.95,
    startSize: 0.16,
    endSize: 0.44,
    lifeSeconds: Object.freeze([0.07, 0.16]),
    jetSpeed: 5.4,
    spread: 0.26,
    inherit: 0.84,
    drag: 5.5,
    rise: 0.35,
    burst: Object.freeze([6, 10]),
    burstWindow: 0.28,
    cooldown: 0.45,
    liftThrottle: 0.45,
    releaseThrottle: 0.12,
    liftRpm: 3600,
    shiftRpm: 4200,
    shiftThrottle: 0.55,
    ports: EXHAUST_PORTS.porsche,
  }),
  g63: Object.freeze({
    color: Object.freeze([1.0, 0.5, 0.12]),
    coreColor: Object.freeze([1.0, 0.9, 0.62]),
    endColor: Object.freeze([0.72, 0.08, 0.01]),
    opacity: 0.95,
    startSize: 0.24,
    endSize: 0.74,
    lifeSeconds: Object.freeze([0.09, 0.2]),
    jetSpeed: 4.6,
    spread: 0.32,
    inherit: 0.82,
    drag: 5.0,
    rise: 0.55,
    burst: Object.freeze([5, 9]),
    burstWindow: 0.38,
    cooldown: 0.55,
    liftThrottle: 0.45,
    releaseThrottle: 0.12,
    liftRpm: 3300,
    shiftRpm: 4000,
    shiftThrottle: 0.55,
    ports: EXHAUST_PORTS.g63,
  }),
});

export function flameProfileFor(id) {
  return FLAME_PROFILES[id] ?? FLAME_PROFILES.porsche;
}

/**
 * Classifies a backfire from two consecutive driving samples.
 * Fires on a high-rev lift-off or an upshift under full throttle.
 * @returns {'lift' | 'upshift' | null}
 */
export function backfireKind(previous, current, profile) {
  if (!previous) return null;
  const prevThrottle = clamp(previous.throttle ?? 0, 0, 1);
  const throttle = clamp(current.throttle ?? 0, 0, 1);
  const prevRpm = previous.rpm ?? 0;
  const prevGear = gearFor(previous.speedKmh ?? 0);
  const gear = gearFor(current.speedKmh ?? 0);

  if (
    gear > prevGear &&
    prevThrottle >= profile.shiftThrottle &&
    throttle >= profile.shiftThrottle &&
    prevRpm >= profile.shiftRpm
  ) {
    return 'upshift';
  }
  if (
    prevThrottle >= profile.liftThrottle &&
    throttle <= profile.releaseThrottle &&
    prevRpm >= profile.liftRpm
  ) {
    return 'lift';
  }
  return null;
}
