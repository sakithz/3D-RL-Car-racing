/**
 * Rear-wheel spin for a burnout. Rapier only spins a wheel through friction impulses, so a
 * burnout keeps its own spin state per rear wheel instead: drive torque spins the wheel up, and
 * friction with the road pushes the car forward with a force capped at grip times load.
 * Pure state, so it can be tested without a physics world.
 */
export const BURNOUT_TYRE = Object.freeze({
  /** Rotational inertia of one wheel and tyre (kg m²). */
  wheelInertia: 1.6,
  /** Sliding friction as a fraction of the load on the wheel. */
  slidingFriction: 1.0,
  /** Slip speed (m/s) over which the friction force goes from zero to full. */
  slipScaleMetresPerSec: 0.5,
  /** Surface speed (m/s) at which the engine stops pushing the wheel faster; a real revs limit. */
  wheelSpeedLimitMs: 45,
});

export function createBurnoutTyres() {
  const spin = [0, 0, 0, 0];
  const angle = [0, 0, 0, 0];

  return {
    /** Extra wheel rotation (rad) to add to the physics rotation, for the visuals. */
    angle: (i) => angle[i],
    spin: (i) => spin[i],
    reset() {
      spin.fill(0);
      angle.fill(0);
    },
    /**
     * Advances the spin of each driven wheel by one step.
     * @param {number} dt seconds
     * @param {{ index: number, radius: number, load: number, forwardSpeed: number, driveTorque: number }[]} wheels
     *   load is newtons on the wheel, forwardSpeed is the car's speed along its heading (m/s)
     * @returns {number} forward force on the car (newtons), summed over the wheels
     */
    step(dt, wheels) {
      let force = 0;
      for (const { index, radius, load, forwardSpeed, driveTorque } of wheels) {
        const slip = spin[index] * radius - forwardSpeed;
        const friction = BURNOUT_TYRE.slidingFriction * Math.max(0, load)
          * Math.tanh(slip / BURNOUT_TYRE.slipScaleMetresPerSec);
        // The road pushes the car along the slip direction and resists the wheel's spin.
        const pull = Math.max(0, 1 - (spin[index] * radius) / BURNOUT_TYRE.wheelSpeedLimitMs);
        spin[index] += ((driveTorque * pull - friction * radius) / BURNOUT_TYRE.wheelInertia) * dt;
        angle[index] += spin[index] * dt;
        force += friction;
      }
      return force;
    },
    /** Stops the spin model, for when no burnout is held. The visual angle is kept. */
    stop() {
      spin.fill(0);
    },
  };
}
