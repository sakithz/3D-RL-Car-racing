import { powertrain } from './powertrain.js';
import { conditions, longitudinal } from './telemetry.js';
import { frictionFactor, newTyres, updateTyre } from './tyres.js';
import { createBurnoutTyres } from './burnoutTyres.js';
import R from '@dimforge/rapier3d-compat';
import dimensions from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { DRIVING_ASSISTS, GRIP, PHYSICS } from '../config.js';

// Simulation tuning. Body origin is at the mass centre above the axle midpoint.
export const tuning = {
  porsche: { mass: 1450, torqueScale: 1, com: 0.4, acceleration: 7.6, wheelPowerW: 375000, rest: 0.24, dragArea: 0.66, frontBrakeShare: 0.62, brakeStrength: 1.3, frictionSlip: 1.5, lateralLimit: 11, steeringRate: 1.7 },
  g63: { mass: 2550, torqueScale: 0.9414, com: 0.64, acceleration: 7.4, wheelPowerW: 453200, rest: 0.32, dragArea: 1.38, frontBrakeShare: 0.64, frictionSlip: 1.42, lateralLimit: 8.7, steeringRate: 1.6 },
};
// Burnout settings. Used only while a burnout is held; normal driving never reads them.
// driveTorqueNm is per rear wheel; frontBrakeN holds the front wheels against the rear spin.
const burnoutDrive = {
  porsche: { driveTorqueNm: 2600, frontBrakeN: 60000 },
  g63: { driveTorqueNm: 3000, frontBrakeN: 60000 },
};
// Hardcore handling: tyres give less grip before they break away, and the steering responds more
// slowly. Each value scales the baseline above (1 = unchanged).
// Weight transfer: softer suspension lets the car pitch more under braking and power, so load
// moves between the axles. The handbrake locks the rear wheels with a brake grip does not limit.
// Steering weight: the wheel turns slower as speed rises, and heavier cars lose more of it.
// weightLoss is the share of turning rate lost at speed for a car of referenceMassKg; weightSpeedMs
// is the speed at which half of that loss applies.
const HARDCORE = Object.freeze({
  grip: 1.2, steering: 1.05, transfer: 0.8, handbrakeN: 6000,
  weightLoss: 0.1, weightSpeedMs: 15, referenceMassKg: 1550, minSteeringRate: 0.3,
  // How fast the wheel follows the driver (1/s): turning in, and returning to centre.
  steerInRate: 24, steerReturnRate: 20,
  // Seconds to wind on full lock. At speed the lock is small, so without this a key tap is a full turn.
  lockSeconds: 0.1,
});
// Boost multiplies forward drive force and the engine power behind it. Tyre grip still limits it.
const BOOST = Object.freeze({ forceScale: 1.6 });
// Estimated peak longitudinal friction on asphalt, scaled by the surface ratios.
const peakFriction = 1.25 * HARDCORE.grip;
// Drive efficiency and rolling deceleration (m/s²).
const terrain = {
  asphalt: { drive: 1, resistance: 0.14 },
  kerb: { drive: 0.9, resistance: 0.25 },
  grass: { drive: 0.88, resistance: 0.38 },
  gravel: { drive: 0.82, resistance: 0.65 },
};
const dt = PHYSICS.timeStepSeconds;
const stiffness = 42 * HARDCORE.transfer;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function createVehicle(world, id, spawn = { x: 0, y: 0, z: 0, yaw: 0 }, options = {}) {
  // Run-profile flags (see PROFILES in config.js). The defaults are the human profile.
  const { training = false } = options;
  // Driving assists are switched live by setRunProfile (AI drive turns them off).
  let assisted = options.assists ?? !training;
  // Live run-profile flags: setRunProfile changes these while the car exists (AI drive switches them).
  let fixedGrip = options.fixedGrip ?? false;
  let tyreWear = options.tyreWear ?? true;
  const angularDamping = (on) => (on ? DRIVING_ASSISTS.angularDamping : 0);
  const { torqueScale, gripScale } = conditions({ torqueScale: tuning[id].torqueScale, ...options });
  const weather = options.weather ?? conditions(options);
  const spec = dimensions[id];
  const { mass, com, acceleration, wheelPowerW, rest, dragArea, frontBrakeShare, frictionSlip, brakeStrength = 1 } = tuning[id];
  const gearbox = powertrain(id, spec.wheels[0].radius);
  const tyres = options.tyres ?? newTyres(weather.ambientC);
  const body = world.createRigidBody(
    R.RigidBodyDesc.dynamic()
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setAngularDamping(angularDamping(assisted)),
  );
  // Keep the chassis above kerbs and let the suspension support the vehicle.
  const floor = Math.max(spec.clearance, 0.14);
  const half = { x: spec.width * 0.47, y: (spec.height - floor) / 2, z: spec.length * 0.48 };
  const collider = world.createCollider(
    R.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setTranslation(spec.centre[0], floor + half.y - com, spec.centre[2])
      .setDensity(0),
    body,
  );
  const { x, y, z } = half;
  body.setAdditionalMassProperties(
    mass,
    { x: 0, y: 0, z: 0 },
    { x: (mass * (y * y + z * z)) / 3, y: (mass * (x * x + z * z)) / 3, z: (mass * (x * x + y * y)) / 3 },
    { x: 0, y: 0, z: 0, w: 1 },
    true,
  );
  // Swapping cars primes the suspension before world.step(). A zero mass here
  // would produce NaN wheel rotations when starting from rest.
  body.recomputeMassPropertiesFromColliders();
  const controller = world.createVehicleController(body);
  controller.indexUpAxis = 1;
  controller.setIndexForwardAxis = 2;
  const loadedLength = rest - PHYSICS.gravity / (4 * stiffness);
  spec.wheels.forEach(({ centre: [x, , z], radius }, i) => {
    controller.addWheel(
      { x, y: radius + loadedLength - com, z },
      { x: 0, y: -1, z: 0 },
      { x: -1, y: 0, z: 0 },
      rest,
      radius,
    );
    controller.setWheelSuspensionStiffness(i, stiffness);
    controller.setWheelSuspensionCompression(i, 5);
    controller.setWheelSuspensionRelaxation(i, 6);
    controller.setWheelMaxSuspensionTravel(i, rest * 0.7);
    controller.setWheelMaxSuspensionForce(i, mass * 10);
    controller.setWheelFrictionSlip(i, frictionSlip);
  });
  const surfaces = Array(4).fill(null);
  // Wheel rays must not climb posts or guardrails. The chassis still hits them.
  const groundOnly = spawn.groundSurfaces ? collider => spawn.groundSurfaces.has(collider.handle) : undefined;
  function updateContacts() {
    controller.updateVehicle(dt, undefined, undefined, groundOnly);
    sampleSurfaces();
  }
  function sampleSurfaces() {
    for (let i = 0; i < 4; i++) {
      const ground = controller.wheelIsInContact(i) && controller.wheelGroundObject(i);
      surfaces[i] = ground ? (spawn.groundSurfaces?.get(ground.handle) ?? 'asphalt') : null;
    }
  }
  let angle = 0;
  const burnoutTyres = createBurnoutTyres();
  function reset({ x, y, z, yaw = 0 } = spawn) {
    angle = 0;
    burnoutTyres.reset();
    gearbox.reset();
    body.setTranslation({ x, y: y + com + 0.12, z }, true);
    body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
  reset();
  function updateSteering(steering = 0, speed = 0) {
    const lateralLimit = tuning[id].lateralLimit * HARDCORE.steering;
    // speedShare is 0 when parked and approaches 1 at speed. Heavier cars lose more turning rate.
    const speedShare = speed / (speed + HARDCORE.weightSpeedMs);
    const heaviness = mass / HARDCORE.referenceMassKg;
    const weight = Math.max(HARDCORE.minSteeringRate, 1 - HARDCORE.weightLoss * heaviness * speedShare);
    const steeringRate = tuning[id].steeringRate
      * (assisted ? HARDCORE.steering : DRIVING_ASSISTS.fixedSteeringRateScale) * weight;
    // The bicycle angle assumes no tyre slip. Allow extra lock for slip and
    // countersteering, keeping the full mechanical range without assists.
    const geometric = Math.atan2(lateralLimit * spec.wheelbase, speed * speed);
    const slipAllowance = 0.046 * speed / (speed + 15);
    // A bent tie rod can pull harder than the high-speed steering limit.
    // Preserve enough travel to let the driver counter that pull manually.
    const alignment = Math.abs(tyres[0].toeRad + tyres[1].toeRad) / 2;
    const maxAngle = assisted
      ? Math.min(DRIVING_ASSISTS.fixedMaxSteerRad, geometric + slipAllowance + alignment)
      : DRIVING_ASSISTS.fixedMaxSteerRad;
    const input = clamp(steering, -1, 1);
    const shaping = assisted
      ? DRIVING_ASSISTS.steerShapingBase + DRIVING_ASSISTS.steerShapingCurve * input * input
      : 1;
    const target = -input * shaping * maxAngle;
    const rate = assisted
      ? (Math.abs(target) < Math.abs(angle) || target * angle < 0 ? HARDCORE.steerReturnRate : HARDCORE.steerInRate)
      : (target === 0 ? DRIVING_ASSISTS.fixedSteerReturnRate : DRIVING_ASSISTS.fixedSteerInRate);
    const change = (target - angle) * (1 - Math.exp(-rate * dt));
    // Winding lock on is progressive; unwinding and countersteering keep the full rate.
    const windingOn = assisted && Math.abs(target) > Math.abs(angle) && target * angle >= 0;
    const turnRate = windingOn ? Math.min(steeringRate, maxAngle / HARDCORE.lockSeconds) : steeringRate;
    angle += clamp(change, -turnRate * dt, turnRate * dt);
    // Ackermann geometry: both front wheels turn around a common point on the rear axle.
    const curvature = Math.tan(angle) / spec.wheelbase;
    for (let i = 0; i < 2; i++) {
      const tyre = tyres[i];
      const lateralOffset = spec.wheels[i].centre[0];
      const wheelAngle = Math.atan2(spec.wheelbase * curvature, 1 - lateralOffset * curvature);
      const steer = wheelAngle * (1 - 0.4 * tyre.suspensionDamage) + tyre.toeRad;
      controller.setWheelSteering(i, steer);
    }
  }

  // Call once before each world.step(). Positive steering turns right.
  // burnout (0 to 1) spins the rear wheels in their own model and holds the front wheels with a
  // brake that grip does not limit. At 0 the normal driving path is unchanged.
  function update({ steering = 0, throttle = 0, brake = 0, burnout = 0, handbrake = false, boost = false } = {}) {
    const burn = clamp(burnout, 0, 1);
    const { ambientC, wetness } = weather;
    const { forward, lateral } = longitudinal(body);
    const speed = Math.abs(forward);
    updateSteering(steering, speed);
    const brakeImpulse = clamp(brake, 0, 1) * mass * 10 * brakeStrength * dt;
    const velocity = body.linvel();
    const planarSpeed = Math.hypot(velocity.x, velocity.z);
    // Limit wheel force by launch torque and available power (P = F v).
    const forceLimit = Math.min(mass * acceleration, wheelPowerW / Math.max(1, planarSpeed));
    const yawRate = body.angvel().y;
    const requested = gearbox.update(forward, brake > 0 ? 0 : clamp(throttle, -1, 1), dt);
    const boostScale = boost && requested > 0 ? BOOST.forceScale : 1;
    const driveForce = clamp(requested * boostScale, -forceLimit, forceLimit * boostScale) * torqueScale;
    let rolling = 0;
    const burnoutWheels = [];
    for (let i = 0; i < 4; i++) {
      const tyre = tyres[i];
      const tyreFactor = fixedGrip ? 1 : frictionFactor(tyre, wetness);
      const grip = (GRIP[surfaces[i]] ?? 1) * tyreFactor * gripScale;
      controller.setWheelSuspensionStiffness(i, stiffness * (1 - 0.55 * tyre.suspensionDamage));
      const surface = terrain[surfaces[i]] ?? terrain.asphalt;
      if (surfaces[i]) rolling += (surface.resistance + 1.2 * tyre.wheelDamage + wetness * 0.08) / 4;
      controller.setWheelFrictionSlip(i, frictionSlip * grip * HARDCORE.grip);
      controller.setWheelSideFrictionStiffness(i, grip);
      const [lateralOffset, , axle] = spec.wheels[i].centre;
      const steer = controller.wheelSteering(i);
      // Use the last suspension sample. An unloaded wheel cannot transmit force.
      const load = surfaces[i] ? Math.max(0, controller.wheelSuspensionForce(i)) : 0;
      const traction = peakFriction * grip * load;
      // Reserve grip for cornering based on the last tyre impulse. Rapier
      // resolves the new side impulse after we submit drive and brake forces.
      const sideForce = controller.wheelSideImpulse(i) / dt;
      const remaining = Math.sqrt(Math.max(0, traction ** 2 - sideForce ** 2));
      const normalDrive = clamp(driveForce * surface.drive / 4, -remaining, remaining);
      controller.setWheelEngineForce(i, burn > 0 && i >= 2 ? 0 : normalDrive);
      if (burn > 0 && i >= 2) {
        burnoutWheels.push({ index: i, radius: spec.wheels[i].radius, load, forwardSpeed: forward, driveTorque: burn * burnoutDrive[id].driveTorqueNm });
      }
      const axleShare = i < 2 ? frontBrakeShare : 1 - frontBrakeShare;
      const braking = brakeImpulse * axleShare / 2;
      // Allow braking to take priority over lateral force when the tyre is
      // saturated. Rapier resolves their combined impulse in the current step.
      if (burn > 0) controller.setWheelBrake(i, i < 2 ? burn * burnoutDrive[id].frontBrakeN : 0);
      else if (handbrake && i >= 2) controller.setWheelBrake(i, HARDCORE.handbrakeN);
      else controller.setWheelBrake(i, Math.min(braking, traction * dt));
      const vx = lateral + yawRate * axle;
      const vz = forward - yawRate * lateralOffset;
      const demand = driveForce * surface.drive / 4 - Math.sign(vz) * braking / dt;
      updateTyre(tyre, vz * Math.cos(steer) + vx * Math.sin(steer),
        vx * Math.cos(steer) - vz * Math.sin(steer), demand, traction, ambientC, wetness, { wear: tyreWear });
    }
    if (burn > 0) {
      // Friction of the spinning rear tyres pushes the car forward along its heading.
      const pushed = burnoutTyres.step(dt, burnoutWheels);
      const q = body.rotation();
      const sin = 2 * (q.x * q.z + q.w * q.y);
      const cos = 1 - 2 * (q.x ** 2 + q.y ** 2);
      const scale = Math.max(1e-6, Math.hypot(sin, cos));
      body.applyImpulse({ x: (sin / scale) * pushed * dt, y: 0, z: (cos / scale) * pushed * dt }, true);
    } else {
      burnoutTyres.stop();
    }
    // Quadratic air resistance, applied at the centre of mass. No persistent forces on reset.
    const rollingDrag = mass * rolling / Math.max(1, planarSpeed);
    const drag = -(0.5 * 1.225 * (288.15 / (273.15 + ambientC)) * dragArea * planarSpeed + rollingDrag) * dt;
    body.applyImpulse({ x: drag * velocity.x, y: 0, z: drag * velocity.z }, true);
    updateContacts();
  }
  return {
    id, tyres, powertrain: gearbox, body, controller, collider, update, updateSteering, reset, surfaces, sampleSurfaces, updateContacts, spec, com, loadedLength,
    burnoutAngle: (i) => burnoutTyres.angle(i),
    /** Grip and wear rules from a run profile. Temperature, wetness and damage still act unless fixedGrip is on. */
    setRunProfile({ fixedGrip: grip, tyreWear: wear, assists: assist = assisted }) {
      fixedGrip = Boolean(grip);
      tyreWear = Boolean(wear);
      if (Boolean(assist) !== assisted) {
        assisted = Boolean(assist);
        body.setAngularDamping(angularDamping(assisted));
      }
    },
  };
}
