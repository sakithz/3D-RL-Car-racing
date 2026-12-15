import R from '@dimforge/rapier3d-compat';
import { createVehicle } from './vehicle.js';
import { detectImpact } from './damage.js';
import { isLost } from '../track/respawnRule.js';

const zero = { x: 0, y: 0, z: 0 };

// Keep the suspension's settled pose while parked, including on gradients.
export function createDrivingPhysics(world, id, spawn) {
  let car = createVehicle(world, id, spawn);
  const damageByCar = new Map();
  let impact = null;
  let cooldown = 0;
  const damage = () => damageByCar.get(car.id) ?? 0;
  let parked = true;
  let waitingForRelease = false;
  let recovery = spawn;
  let safe = spawn;
  const down = new R.Ray({ ...zero }, { x: 0, y: -1, z: 0 });

  function park() {
    car.body.setLinvel(zero, true);
    car.body.setAngvel(zero, true);
    parked = true;
  }

  function reset(requireRelease = false) {
    impact = null;
    cooldown = 0;
    car.reset(recovery);
    for (let i = 0; i < 120; i++) {
      car.update({ brake: 1 });
      world.step();
    }
    park();
    safe = recovery;
    waitingForRelease = requireRelease;
  }
  reset();

  function changeCar(nextId) {
    impact = null;
    cooldown = 0;
    const previous = car;
    const position = previous.body.translation();
    car = createVehicle(world, nextId, spawn);
    position.y += car.com - previous.com;
    car.body.setTranslation(position, true);
    car.body.setRotation(previous.body.rotation(), true);
    const linear = previous.body.linvel();
    const angular = previous.body.angvel();
    world.removeVehicleController(previous.controller);
    world.removeRigidBody(previous.body);
    // Initialise tyre contacts without adding an extra frame of suspension impulses.
    car.controller.updateVehicle(world.timestep);
    car.sampleSurfaces();
    car.body.setLinvel(linear, true);
    car.body.setAngvel(angular, true);
    return car;
  }

  function step(input) {
    impact = null;
    const drive = Boolean(input.throttle);
    if (!drive) waitingForRelease = false;
    if (parked && (!drive || waitingForRelease)) return 'parked';
    parked = false;
    // Apply gentle braking when the pedals are released so hills cannot keep the car rolling.
    const velocity = car.body.linvel();
    car.update({
      ...input,
      throttle: (input.throttle ?? 0) * (1 - damage() * 0.006),
      brake: drive || input.brake ? input.brake : 0.35,
    });
    world.step();
    cooldown = Math.max(0, cooldown - world.timestep);
    if (!cooldown) {
      impact = detectImpact(world, car, spawn, velocity);
      if (impact) {
        damageByCar.set(car.id, Math.min(100, damage() + impact.amount));
        cooldown = 0.35;
      }
    }
    const p = car.body.translation();
    const q = car.body.rotation();
    down.origin = { x: p.x, y: p.y + 0.5, z: p.z };
    const hit = world.castRay(down, 3, true, R.QueryFilterFlags.ONLY_FIXED);
    // The catch-all is the only ground that is not in groundSurfaces. Air with no ground below is not lost.
    const onCatchAll = Boolean(hit) && !spawn.groundSurfaces.has(hit.collider.handle);
    const lost = isLost({ y: p.y, floorY: spawn.floorY, onCatchAll, roadDistance: spawn.roadDistance(p.x, p.z) });
    if (lost || 1 - 2 * (q.x * q.x + q.z * q.z) < 0.45) {
      const finalImpact = impact;
      reset(true);
      impact = finalImpact;
      return 'recovered';
    }
    if (hit && [0, 1, 2, 3].every((i) => car.controller.wheelIsInContact(i))) {
      safe = {
        x: p.x,
        y: down.origin.y - hit.timeOfImpact,
        z: p.z,
        yaw: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)),
      };
      const v = car.body.linvel();
      if (!drive && Math.hypot(v.x, v.z) < 0.25) park();
    }
    return 'advanced';
  }
  return {
    get damage() { return damage(); },
    get impact() { return impact; },
    repair() { damageByCar.delete(car.id); },
    get car() {
      return car;
    },
    step,
    reset,
    changeCar,
    // Record actual drivable ground, since interpolated gates can be off the asphalt.
    checkpoint() {
      recovery = safe;
    },
  };
}
