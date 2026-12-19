import { damageCorners, newTyres } from './tyres.js';
import { conditions, instruments } from './telemetry.js';
import R from '@dimforge/rapier3d-compat';
import { createVehicle } from './vehicle.js';
import { detectImpact } from './damage.js';
import { isLost } from '../track/respawnRule.js';
import { DRIVING_ASSISTS, ROLLOVER } from '../config.js';

const zero = { x: 0, y: 0, z: 0 };
const differs = (value, saved) => Object.keys(saved).some((key) => value[key] !== saved[key]);
// Ticks the suspension is allowed to settle after a car is placed, before the episode starts.
const SETTLE_TICKS = 120;

// Keep the suspension's settled pose while parked, including on gradients.
// options.damage (default true) is a run-profile flag: when false, impacts are still detected
// (for wallHit) but add no damage and damage no tyres or suspension.
export function createDrivingPhysics(world, id, spawn, options = {}) {
  const { training = false } = options;
  const weather = conditions(options);
  let sensors = instruments(options);
  const sets = new Map();
  // Run-profile flags that can change while the world exists (see setRunProfile).
  let run = {
    lamps: Boolean(spawn.lamps),
    damage: options.damage ?? true,
    tyreWear: options.tyreWear ?? true,
    fixedGrip: options.fixedGrip ?? false,
    assists: options.assists ?? !training,
  };
  const counters = { autoBrake: 0, recoveries: 0, lostRespawns: 0 };
  function build(model) {
    if (!sets.has(model)) sets.set(model, newTyres(weather.ambientC));
    return createVehicle(world, model, spawn, {
      ...options, fixedGrip: run.fixedGrip, tyreWear: run.tyreWear, assists: run.assists, weather, tyres: sets.get(model),
    });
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
    settle();
    // Suspension settling is outside the episode. Discard any startup scrub.
    if (training) car.tyres.splice(0, 4, ...newTyres(weather.ambientC));
    sensors.reset(car, damage());
    safe = pose;
    waitingForRelease = requireRelease;
  }

  function settle() {
    for (let i = 0; i < SETTLE_TICKS; i++) {
      car.update({ brake: 1 });
      world.step();
    }
    park();
  }

  // Full episode restart for the training environment. Unlike reset(), this rebuilds the car: its
  // rigid bodies, vehicle controller, tyres, suspension, gearbox, damage and sensors. The track
  // colliders are static and are left alone. After it, the car is in the same state as a new world's.
  function restart(pose = recovery, sensorSeed = options.seed) {
    world.removeVehicleController(car.controller);
    world.removeRigidBody(car.body);
    sets.clear();
    damageByCar.clear();
    car = build(id);
    termination = null;
    impact = null;
    cooldown = 0;
    car.reset(pose);
    settle();
    car.tyres.splice(0, 4, ...newTyres(weather.ambientC));
    sensors = instruments({ ...options, seed: sensorSeed });
    sensors.reset(car, 0);
    safe = pose;
    recovery = pose;
    waitingForRelease = false;
    counters.autoBrake = 0;
    counters.recoveries = 0;
    counters.lostRespawns = 0;
  }
  reset();

  // Switches the run-profile flags in place: lamp collisions, impact damage, tyre wear, fixed grip
  // and driving assists. Turning damage off also clears the damage that is already on the car, so
  // a run without damage starts clean. snapshot() and restore() bring the earlier state back.
  function setRunProfile(profile) {
    for (const key of Object.keys(run)) {
      if (typeof profile[key] !== 'boolean') throw new TypeError(`Run profile ${key} must be true or false`);
    }
    if (profile.lamps && !spawn.lamps) throw new RangeError('This world was built without lamp posts');
    if (run.damage && !profile.damage) clearDamage();
    run = {
      lamps: profile.lamps,
      damage: profile.damage,
      tyreWear: profile.tyreWear,
      fixedGrip: profile.fixedGrip,
      assists: profile.assists,
    };
    car.setRunProfile(run);
    spawn.lamps?.setCollidable(run.lamps);
  }

  function clearDamage() {
    damageByCar.clear();
    for (const tyres of sets.values()) {
      for (const tyre of tyres) {
        tyre.wheelDamage = 0;
        tyre.suspensionDamage = 0;
        tyre.toeRad = 0;
      }
    }
  }

  // Everything a run profile can change: the flags, weather, damage, tyre state and lamp posts.
  // The car's own position and velocity are not part of it.
  function snapshot() {
    const lamps = spawn.lamps ? spawn.lamps.lamps.map((lamp) => ({
      health: lamp.health,
      broken: lamp.broken,
      collidable: lamp.collider.isEnabled(),
      bodyType: lamp.body.bodyType(),
      translation: { ...lamp.body.translation() },
      rotation: { ...lamp.body.rotation() },
      linvel: { ...lamp.body.linvel() },
      angvel: { ...lamp.body.angvel() },
    })) : null;
    return {
      run: { ...run },
      weather: { ...weather },
      damage: [...damageByCar],
      tyres: [...sets].map(([model, tyres]) => [model, tyres.map((tyre) => ({ ...tyre }))]),
      lamps,
    };
  }

  function restore(saved) {
    setRunProfile(saved.run);
    Object.assign(weather, saved.weather);
    damageByCar.clear();
    for (const [id, value] of saved.damage) damageByCar.set(id, value);
    for (const [model, tyres] of saved.tyres) {
      const live = sets.get(model);
      if (!live) throw new Error(`No tyres for ${model} to restore`);
      tyres.forEach((tyre, i) => Object.assign(live[i], tyre));
    }
    saved.lamps?.forEach((state, i) => {
      const lamp = spawn.lamps.lamps[i];
      const body = lamp.body;
      lamp.health = state.health;
      lamp.broken = state.broken;
      if (body.bodyType() !== state.bodyType) body.setBodyType(state.bodyType, false);
      // Rapier renormalises a quaternion on every write, so a pose that is already right is left alone.
      if (differs(body.translation(), state.translation)) body.setTranslation(state.translation, false);
      if (differs(body.rotation(), state.rotation)) body.setRotation(state.rotation, false);
      if (differs(body.linvel(), state.linvel)) body.setLinvel(state.linvel, false);
      if (differs(body.angvel(), state.angvel)) body.setAngvel(state.angvel, false);
      lamp.collider.setEnabled(state.collidable);
    });
  }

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
    if (run.assists && parked && (!drive || waitingForRelease)) {
      car.updateSteering(input.steering);
      return 'parked';
    }
    parked = false;
    // Only the interactive driver with assists gets automatic braking on pedal release.
    const brake = input.brake ?? 0;
    const automaticBrake = run.assists && !drive && brake === 0;
    if (automaticBrake) counters.autoBrake += 1;
    car.update({
      ...input,
      throttle: (input.throttle ?? 0) * (1 - damage() * 0.006),
      brake: automaticBrake ? DRIVING_ASSISTS.releaseBrake : brake,
    });
    // Sample after tyre and drag impulses to isolate collision losses.
    const velocity = car.body.linvel();
    world.step();
    cooldown = Math.max(0, cooldown - world.timestep);
    if (!cooldown) {
      impact = detectImpact(world, car, spawn, velocity);
      if (impact) {
        if (run.damage) {
          damageByCar.set(car.id, Math.min(100, damage() + impact.amount));
          damageCorners(car, impact);
          if (impact.type === 'lamp') spawn.lamps?.hit(impact, car.body, velocity);
        }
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
    const tipped = 1 - 2 * (q.x * q.x + q.z * q.z) < ROLLOVER.uprightMin;
    function recover() {
      counters.recoveries += 1;
      const finalImpact = impact;
      reset(true);
      impact = finalImpact;
      return 'recovered';
    }
    if (lost) {
      if (training) {
        termination = 'off-map';
        return 'terminated';
      }
      // The isLost respawn stays in AI drive as a safety net, but it is counted as a failure.
      counters.lostRespawns += 1;
      return recover();
    }
    if (tipped) {
      // Live driving with assists recovers from a rollover; without them it fails like training.
      if (training || !run.assists) {
        termination = 'rollover';
        return 'terminated';
      }
      return recover();
    }
    if (damage() >= 100 && (training || !run.assists)) {
      termination = 'damage';
      return 'terminated';
    }
    if (hit && spawn.groundSurfaces.has(hit.collider.handle) && [0, 1, 2, 3].every((i) => car.controller.wheelIsInContact(i))) {
      safe = {
        x: p.x,
        y: down.origin.y - hit.timeOfImpact,
        z: p.z,
        yaw: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)),
      };
      const v = car.body.linvel();
      if (run.assists && !drive && Math.hypot(v.x, v.z) < DRIVING_ASSISTS.parkSpeedMs) park();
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
    get runProfile() { return { ...run }; },
    /** Ticks where automatic braking on pedal release intervened since the last restart. */
    get autoBrakeCount() { return counters.autoBrake; },
    /** Checkpoint recoveries since the last restart (off-map or rollover safety nets). */
    get recoveryCount() { return counters.recoveries; },
    /** Recoveries caused by the isLost rule specifically since the last restart. */
    get lostRespawnCount() { return counters.lostRespawns; },
    setRunProfile,
    snapshot,
    restore,
    repair() {
      damageByCar.delete(car.id);
      car.tyres.splice(0, 4, ...newTyres(weather.ambientC));
    },
    get car() {
      return car;
    },
    step,
    reset,
    restart,
    relocate,
    changeCar,
    // Record actual drivable ground, since interpolated gates can be off the asphalt.
    checkpoint() {
      recovery = safe;
    },
  };
}
