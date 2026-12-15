import { ENGINE, engineRpm } from './gearbox.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Exhaust outlets in each car's root-local coordinates (metres, origin at the
 * centre of mass, +Z forward). Positions come from the exhaust geometry in the
 * GLB models; R34 has two rear tips and G63 has twin side exits each side.
 */
export const EXHAUST_PORTS = Object.freeze({
  r34: Object.freeze([
    Object.freeze({ position: Object.freeze([0.485, -0.114, -2.33]), direction: Object.freeze([0, 0, -1]) }),
    Object.freeze({ position: Object.freeze([-0.485, -0.114, -2.33]), direction: Object.freeze([0, 0, -1]) }),
  ]),
  g63: Object.freeze([
    Object.freeze({ position: Object.freeze([1.005, -0.247, -0.805]), direction: Object.freeze([1, 0, -0.15]) }),
    Object.freeze({ position: Object.freeze([1.005, -0.247, -0.67]), direction: Object.freeze([1, 0, -0.15]) }),
    Object.freeze({ position: Object.freeze([-1.005, -0.247, -0.805]), direction: Object.freeze([-1, 0, -0.15]) }),
    Object.freeze({ position: Object.freeze([-1.005, -0.247, -0.67]), direction: Object.freeze([-1, 0, -0.15]) }),
  ]),
});

/**
 * Per-vehicle exhaust smoke. `level` names the relative amount of smoke:
 * the R34 is a light petrol haze, while the G63 is a much heavier diesel cloud.
 * All sizes are diameters in metres.
 */
export const SMOKE_PROFILES = Object.freeze({
  r34: Object.freeze({
    level: 1,
    ratePerSecond: 24,
    opacity: 0.34,
    color: Object.freeze([0.84, 0.86, 0.9]),
    startSize: 0.08,
    endSize: 0.68,
    lifeSeconds: Object.freeze([0.75, 1.15]),
    jetSpeed: 1.5,
    spread: 0.5,
    inherit: 0.62,
    drag: 1.8,
    rise: 3.4,
    ports: EXHAUST_PORTS.r34,
  }),
  g63: Object.freeze({
    level: 2,
    ratePerSecond: 46,
    opacity: 0.52,
    color: Object.freeze([0.17, 0.17, 0.18]),
    startSize: 0.15,
    endSize: 1.15,
    lifeSeconds: Object.freeze([0.95, 1.5]),
    jetSpeed: 2,
    spread: 0.65,
    inherit: 0.58,
    drag: 1.6,
    rise: 4.8,
    ports: EXHAUST_PORTS.g63,
  }),
});

export function smokeProfileFor(id) {
  return SMOKE_PROFILES[id] ?? SMOKE_PROFILES.r34;
}

/**
 * How hard the exhaust is smoking, from 0 at a stationary idle to 1 under full
 * load. Moving off throttle leaves a light trail; throttle and revs add the rest.
 */
export function smokeLoad({ speedKmh = 0, throttle = 0, rpm } = {}) {
  const speed = clamp(Math.abs(speedKmh) / 220, 0, 1);
  const pedal = clamp(throttle, 0, 1);
  const engineRpmValue = rpm ?? engineRpm(speedKmh, pedal);
  const revs = clamp((engineRpmValue - ENGINE.idleRpm) / (ENGINE.redlineRpm - ENGINE.idleRpm), 0, 1);
  const moving = speed > 0.002 ? 0.08 + 0.14 * speed : 0;
  const underThrottle = pedal * (0.35 + 0.65 * revs);
  return clamp(moving + underThrottle, 0, 1);
}
