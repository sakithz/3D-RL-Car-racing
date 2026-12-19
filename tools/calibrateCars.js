// Compare launch results to published road tests. Fit one effective drive multiplier per car.
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../src/config.js';
import { addPlane } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createWorldOwner } from '../src/physics/worldOwner.js';

await R.init();
const dt = PHYSICS.timeStepSeconds;
// Sources, variants and conditions are documented in docs/calibration.md.
const targets = {
  r34: { speed: 62 * 0.44704, seconds: 5, quarterSeconds: 13.2 },
  g63: { speed: 100 / 3.6, seconds: 4.3 },
};
function run(model, torqueScale) {
  const owner = createWorldOwner(R, { x: 0, y: -PHYSICS.gravity, z: 0 }, { timeStepSeconds: dt });
  const { world } = owner;
  try {
    const sim = createDrivingPhysics(world, model, addPlane(world), { training: true, torqueScale });
    let seconds;
    for (let i = 1; i < 25 / dt; i++) {
      if (sim.step({ throttle: 1 }) !== 'advanced') throw Error('Interrupted acceleration test');
      if (sim.telemetry.speedMps >= targets[model].speed) seconds ??= i * dt;
      if (sim.car.body.translation().z >= 402.336 && seconds) return { seconds, quarterSeconds: i * dt };
    }
    throw Error('Could not complete launch');
  } finally {
    owner.dispose();
  }
}

for (const [model, ref] of Object.entries(targets)) {
  const baseline = run(model, 1);
  let min = 0.7, max = 1.3;
  for (let i = 0; i < 8; i++) {
    const scale = (min + max) / 2;
    if (run(model, scale).seconds > ref.seconds) min = scale;
    else max = scale;
  }
  const torqueScale = +max.toFixed(4);
  const fitted = run(model, torqueScale);
  console.log(JSON.stringify({ model, targetSeconds: ref.seconds, baseline, torqueScale, fitted,
    quarterErrorSeconds: ref.quarterSeconds ? fitted.quarterSeconds - ref.quarterSeconds : null },
    (_, v) => typeof v === 'number' ? +v.toFixed(4) : v, 2));
}
