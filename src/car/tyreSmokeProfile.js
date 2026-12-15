/**
 * Tyre smoke from the rear wheels during a burnout. Same particle system as the exhaust smoke,
 * with its own look: a dense, white-grey cloud that hangs low and spreads across the rear axle.
 * Sizes are diameters in metres.
 */
export const TYRE_SMOKE = Object.freeze({
  ratePerSecond: 80,
  opacity: 0.6,
  color: Object.freeze([0.86, 0.86, 0.88]),
  startSize: 0.3,
  endSize: 2.1,
  lifeSeconds: Object.freeze([0.9, 1.7]),
  jetSpeed: 0.7,
  spread: 0.95,
  inherit: 0.15,
  drag: 2.4,
  rise: 1.4,
});

/**
 * The tyre smoke profile for one car, with a port at each rear wheel. Wheel centres come from the
 * car's measurements, which share the root frame the exhaust ports use.
 * @param {{ wheels: { centre: number[], radius: number }[] }} spec
 */
export function tyreSmokeProfileFor(spec) {
  const rear = spec.wheels.slice(2);
  const ports = rear.map(({ centre: [x, y, z], radius }) => ({
    position: [x, y - radius * 0.6, z],
    direction: [0, 0, -1],
  }));
  return { ...TYRE_SMOKE, ports };
}
