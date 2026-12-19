// Repeatable straight-line comparisons for tuning. No rendering or driver assists.
import R from '@dimforge/rapier3d-compat';
import { PHYSICS, GRIP } from '../src/config.js';
import { addPlane } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createWorldOwner } from '../src/physics/worldOwner.js';

await R.init();
const dt = PHYSICS.timeStepSeconds;
const entry = 100 / 3.6;

function measure(id, surface) {
  const owner = createWorldOwner(R, { x: 0, y: -PHYSICS.gravity, z: 0 }, { timeStepSeconds: dt });
  const { world } = owner;
  try {
    const spawn = addPlane(world);
    for (const handle of spawn.groundSurfaces.keys()) spawn.groundSurfaces.set(handle, surface);
    const sim = createDrivingPhysics(world, id, spawn, { training: true });
    const body = sim.car.body;
    const speed = () => body.linvel().z;
    const step = (action) => {
      if (sim.step(action) !== 'advanced' || !Number.isFinite(speed())) {
        throw new Error(`${id} on ${surface} failed at ${body.translation().z} m (${sim.termination})`);
      }
    };
    let ticks = 0;
    while (speed() < entry && ticks * dt < 25) {
      step({ throttle: 1 });
      ticks++;
    }
    if (speed() < entry) throw new Error('Did not reach 100 km/h');
    const startAt100 = () => {
      sim.reset();
      body.setLinvel({ x: 0, y: 0, z: entry }, true);
    };
    startAt100();
    for (let i = 0; i < Math.round(5 / dt); i++) step({});
    const coast = speed() * 3.6;
    startAt100();
    const start = body.translation().z;
    for (let i = 0; i < 20 / dt && speed() > 0.1; i++) step({ brake: 1 });
    if (Math.abs(speed()) > 0.1) throw new Error('Did not stop');
    return { id, surface, zeroTo100Seconds: ticks * dt, coastAfter5sKmh: coast, brakingMetres: body.translation().z - start };
  } finally {
    owner.dispose();
  }
}

const rows = ['r34', 'g63'].flatMap(id => Object.keys(GRIP).map(surface => measure(id, surface)));
console.log(JSON.stringify(rows, (key, value) => typeof value === 'number' ? Number(value.toFixed(2)) : value, 2));
