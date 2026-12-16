import { ROLLOVER } from '../config.js';
import { longitudinal } from '../physics/telemetry.js';

/** Surface name reported for a wheel that has no ground contact. */
export const AIR = 'air';

/** Yaw about +Y (rad), with 0 facing +Z: the same convention as the centreline heading. */
export function yawOf(q) {
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

/**
 * Reads the car into the environment's state: a plain object of numbers, strings, booleans and
 * arrays. No Three.js or Rapier objects. Every field is documented in docs/rl-env.md.
 *
 * @param {ReturnType<typeof import('../physics/drivingPhysics.js').createDrivingPhysics>} sim
 * @param {{ simTime: number, progressM: number, terminated: boolean, truncated: boolean, reason: string | null }} episode
 */
export function readState(sim, { simTime, progressM, terminated, truncated, reason }) {
  const { car } = sim;
  const { body, tyres, surfaces, controller } = car;
  const p = body.translation();
  const q = body.rotation();
  const w = body.angvel();
  const local = longitudinal(body);
  const upright = 1 - 2 * (q.x * q.x + q.z * q.z);
  const impact = sim.impact;
  const rawSteeringAngle = (controller.wheelSteering(0) + controller.wheelSteering(1)) / 2;
  // Contract steering angle is positive to the right (docs/rl-contract.md). Rapier's wheel
  // steering angle is positive to the left, so the mean of the two front wheels is negated here.
  // Keep exact zero positive so the state round-trips through JSON unchanged.
  const steeringAngle = rawSteeringAngle === 0 ? 0 : -rawSteeringAngle;
  return {
    simTime,
    position: { x: p.x, y: p.y, z: p.z },
    yaw: yawOf(q),
    localVelocity: { forward: local.forward, lateral: local.lateral },
    yawRate: w.y,
    // Contract steering angle is positive to the right (docs/rl-contract.md). Rapier's wheel
    // steering angle is positive to the left, so the mean of the two front wheels is negated here.
    // Keep exact zero positive so the state round-trips through JSON unchanged.
    steeringAngle,
    wheelSlip: tyres.map((tyre) => ({ ratio: tyre.slipRatio, angleRad: tyre.slipAngleRad })),
    surfaces: surfaces.map((surface) => surface ?? AIR),
    flipped: upright < ROLLOVER.uprightMin,
    isLost: sim.termination === 'off-map',
    // A hit on a wall, guardrail, tyre stack, tree or lamp post this step. Landings do not count.
    wallHit: Boolean(impact && impact.type !== 'landing'),
    progressM,
    terminated,
    truncated,
    reason,
  };
}
