import { PHYSICS } from '../config.js';

const dt = PHYSICS.timeStepSeconds;
export function newTyres(ambientC) {
  return Array.from({ length: 4 }, () => ({
    temperatureC: ambientC, wear: 0, slipRatio: 0, slipAngleRad: 0,
    wheelDamage: 0, suspensionDamage: 0, toeRad: 0,
  }));
}

export function damageCorners(car, impact) {
  const { x, z } = impact.point;
  car.tyres.forEach((tyre, i) => {
    const [wx, , wz] = car.spec.wheels[i].centre;
    const distance = Math.hypot(x - wx, z - wz);
    const hit = impact.amount / 100 * (impact.type === 'landing' ? 1 : Math.max(0, 1 - distance / 2.6));
    tyre.wheelDamage = Math.min(1, tyre.wheelDamage + hit);
    tyre.suspensionDamage = Math.min(1, tyre.suspensionDamage + hit * 1.3);
    if (i < 2) tyre.toeRad = Math.sign(wx) * tyre.suspensionDamage * 0.13;
  });
}

export function frictionFactor(tyre, wetness) {
  const cold = Math.max(0, 65 - tyre.temperatureC) * 0.0015;
  const hot = Math.max(0, tyre.temperatureC - 95) * 0.004;
  return Math.max(0.45, 1 - cold - hot) * (1 - 0.45 * wetness)
    * (1 - 0.4 * tyre.wear) * (1 - 0.65 * tyre.wheelDamage);
}

// Approximate longitudinal slip from force demand vs available traction.
// Lateral slip uses the velocity at the wheel including chassis yaw.
// `wear: false` (the training profile) holds the tyre's wear at its current value.
export function updateTyre(t, forward, lateral, demand, traction, ambientC, wetness, { wear = true } = {}) {
  const utilization = traction > 0 ? demand / traction : 0;
  const target = Math.sign(utilization) * Math.min(1, 0.08 * Math.abs(utilization) + Math.max(0, Math.abs(utilization) - 1) * 0.35);
  t.slipRatio += (target - t.slipRatio) * (1 - Math.exp(-dt * 18));
  t.slipAngleRad = traction > 0 ? Math.atan2(lateral, Math.max(1, Math.abs(forward))) : 0;
  const scrub = Math.abs(forward * t.slipRatio) + Math.abs(lateral);
  const heatW = traction * scrub * Math.min(1, Math.abs(utilization) + 5 * Math.abs(t.slipAngleRad));
  const cooling = (t.temperatureC - ambientC) * (45 + 2 * Math.abs(forward) + 120 * wetness);
  t.temperatureC += (heatW - cooling) * dt / 14000;
  if (wear) t.wear = Math.min(1, t.wear + heatW * dt * Math.max(1, t.temperatureC / 95) / 6e7);
}
