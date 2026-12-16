import { damageCorners, newTyres } from './tyres.js';
import { conditions, instruments } from './telemetry.js';
import R from '@dimforge/rapier3d-compat';
import { createVehicle } from './vehicle.js';
import { detectImpact } from './damage.js';
import { isLost } from '../track/respawnRule.js';

const zero = { x: 0, y: 0, z: 0 };

// Keep the suspension's settled pose while parked, including on gradients.
export function createDrivingPhysics(world, id, spawn, options = {}) {
  const { training = false } = options;
  const weather = conditions(options);
  const sensors = instruments(options);
  const sets = new Map();
  function build(model) {
    if (!sets.has(model)) sets.set(model, newTyres(weather.ambientC));
    return createVehicle(world, model, spawn, { ...options, weather, tyres: sets.get(model) });
  }
  let car = build(id);
  let termination = null;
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

  function reset(requireRelease = false, pose = recovery) {
    if (training) {
      damageByCar.clear();
      sets.clear();
      car.tyres.splice(0, 4, ...newTyres(weather.ambientC));
      sets.set(car.id, car.tyres);
    }
    termination = null;
    impact = null;
    cooldown = 0;
    car.reset(pose);
    for (let i = 0; i < 120; i++) {
      car.update({ brake: 1 });
      world.step();
    }
    park();
    // Suspension settling is outside the episode. Discard any startup scrub.
    if (training) car.tyres.splice(0, 4, ...newTyres(weather.ambientC));
    sensors.reset(car, damage());
    safe = pose;
    waitingForRelease = requireRelease;
  }
  reset();

  // Player-requested reset: stay where the car is, unlike automatic recovery, which uses the last checkpoint.
  function relocate() {
    const p = car.body.translation();
    reset(true, spawn.nearestRoad?.(p.x, p.z) ?? recovery);
  }

  function changeCar(nextId) {
    impact = null;
    cooldown = 0;
    const previous = car;
    const position = previous.body.translation();
    car = build(nextId);
    position.y += car.com - previous.com;
    car.body.setTranslation(position, true);
    car.body.setRotation(previous.body.rotation(), true);
    const linear = previous.body.linvel();
    const angular = previous.body.angvel();
    world.removeVehicleController(previous.controller);
    world.removeRigidBody(previous.body);
    // Initialise tyre contacts without adding an extra frame of suspension impulses.
    car.updateContacts();
    car.body.setLinvel(linear, true);
    car.body.setAngvel(angular, true);
    sensors.reset(car, damage());
    return car;
  }

  function step(input) {
    if (termination) return 'terminated';
    input = sensors.apply(input);
    impact = null;
    const drive = Boolean(input.throttle);
    if (!drive) waitingForRelease = false;
    if (!training && parked && (!drive || waitingForRelease)) {
      car.updateSteering(input.steering);
      return 'parked';
    }
    parked = false;
    // Only the interactive driver gets automatic braking on pedal release.
    car.update({
      ...input,
      throttle: (input.throttle ?? 0) * (1 - damage() * 0.006),
      brake: training || drive || input.brake ? input.brake : 0.35,
    });
    // Sample after tyre and drag impulses to isolate collision losses.
    const velocity = car.body.linvel();
    world.step();
    cooldown = Math.max(0, cooldown - world.timestep);
    if (!cooldown) {
      impact = detectImpact(world, car, spawn, velocity);
      if (impact) {
        damageByCar.set(car.id, Math.min(100, damage() + impact.amount));
        damageCorners(car, impact);
        if (impact.type === 'lamp') spawn.lamps?.hit(impact, car.body, velocity);
        cooldown = 0.35;
      }
    }
    sensors.sample(car, input, damage());
    const p = car.body.translation();
    const q = car.body.rotation();
    down.origin = { x: p.x, y: p.y + 0.5, z: p.z };
    const hit = world.castRay(down, 3, true, R.QueryFilterFlags.ONLY_FIXED);
    // The catch-all is the only ground that is not in groundSurfaces. Air with no ground below is not lost.
    const onCatchAll = Boolean(hit) && !spawn.groundSurfaces.has(hit.collider.handle) && !spawn.walls?.has(hit.collider.handle);
    const lost = isLost({ y: p.y, floorY: spawn.floorY, onCatchAll, roadDistance: spawn.roadDistance(p.x, p.z) });
    const tipped = 1 - 2 * (q.x * q.x + q.z * q.z) < 0.45;
    if (training && (lost || tipped || damage() >= 100)) {
      termination = lost ? 'off-map' : tipped ? 'rollover' : 'damage';
      return 'terminated';
    }
    if (lost || tipped) {
      const finalImpact = impact;
      reset(true);
      impact = finalImpact;
      return 'recovered';
    }
    if (hit && spawn.groundSurfaces.has(hit.collider.handle) && [0, 1, 2, 3].every((i) => car.controller.wheelIsInContact(i))) {
      safe = {
        x: p.x,
        y: down.origin.y - hit.timeOfImpact,
        z: p.z,
        yaw: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)),
      };
      const v = car.body.linvel();
      if (!training && !drive && Math.hypot(v.x, v.z) < 0.25) park();
    }
    return 'advanced';
  }
  return {
    get termination() { return termination; },
    get damage() { return damage(); },
    get impact() { return impact; },
    get lamps() { return spawn.lamps ?? null; },
    setWeather({ ambientC, wetness }) {
      Object.assign(weather, conditions({ ...weather, ambientC, wetness }));
    },
    get telemetry() { return sensors.reading; },
    repair() {
      damageByCar.delete(car.id);
      car.tyres.splice(0, 4, ...newTyres(weather.ambientC));
    },
    get car() {
      return car;
    },
    step,
    reset,
    relocate,
    changeCar,
    // Record actual drivable ground, since interpolated gates can be off the asphalt.
    checkpoint() {
      recovery = safe;
    },
  };
}
