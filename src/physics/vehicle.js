import { powertrain } from './powertrain.js';
import { conditions, longitudinal } from './telemetry.js';
import { frictionFactor, newTyres, updateTyre } from './tyres.js';
import R from '@dimforge/rapier3d-compat';
import dimensions from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { GRIP, PHYSICS } from '../config.js';

// Simulation tuning. Body origin is at the mass centre above the axle midpoint.
export const tuning = {
  r34: { mass: 1550, torqueScale: 0.9625, com: 0.42, acceleration: 7, wheelPowerW: 183340, rest: 0.24, dragArea: 0.72, frontBrakeShare: 0.60, brakeStrength: 1.25, lateralLimit: 11.8, steeringRate: 1.7 },
  g63: { mass: 2550, torqueScale: 0.9414, com: 0.64, acceleration: 7.4, wheelPowerW: 453200, rest: 0.32, dragArea: 1.38, frontBrakeShare: 0.64, lateralLimit: 8.7, steeringRate: 1.6 },
};
// Estimated peak longitudinal friction on asphalt, scaled by the surface ratios.
const peakFriction = 1.25;
// Drive efficiency and rolling deceleration (m/s²).
const terrain = {
  asphalt: { drive: 1, resistance: 0.14 },
  kerb: { drive: 0.9, resistance: 0.25 },
  grass: { drive: 0.88, resistance: 0.38 },
  gravel: { drive: 0.82, resistance: 0.65 },
};
const dt = PHYSICS.timeStepSeconds;
const stiffness = 42;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function createVehicle(world, id, spawn = { x: 0, y: 0, z: 0, yaw: 0 }, options = {}) {
  const { training = false } = options;
  const { torqueScale, gripScale } = conditions({ torqueScale: tuning[id].torqueScale, ...options });
  const weather = options.weather ?? conditions(options);
  const spec = dimensions[id];
  const { mass, com, acceleration, wheelPowerW, rest, dragArea, frontBrakeShare, brakeStrength = 1 } = tuning[id];
  const gearbox = powertrain(id, spec.wheels[0].radius);
  const tyres = options.tyres ?? newTyres(weather.ambientC);
  const body = world.createRigidBody(
    R.RigidBodyDesc.dynamic()
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setAngularDamping(training ? 0 : 1.6),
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
    controller.setWheelFrictionSlip(i, 1.6);
  });
  const surfaces = Array(4).fill(null);
  function sampleSurfaces() {
    for (let i = 0; i < 4; i++) {
      const ground = controller.wheelIsInContact(i) && controller.wheelGroundObject(i);
      surfaces[i] = ground ? (spawn.groundSurfaces?.get(ground.handle) ?? 'asphalt') : null;
    }
  }
  let angle = 0;
  function reset({ x, y, z, yaw = 0 } = spawn) {
    angle = 0;
    gearbox.reset();
    body.setTranslation({ x, y: y + com + 0.12, z }, true);
    body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
  reset();
  // Call once before each world.step(). Positive steering turns right.
  function update({ steering = 0, throttle = 0, brake = 0 } = {}) {
    const { ambientC, wetness } = weather;
    const speed = Math.abs(controller.currentVehicleSpeed());
    // Bicycle model: lateral acceleration = speed² * tan(angle) / wheelbase.
    // Ramp keyboard inputs and allow finer gamepad adjustments near centre.
    const { lateralLimit, steeringRate } = tuning[id];
    const maxAngle = training ? 0.54 : Math.min(0.54, Math.atan2(lateralLimit * spec.wheelbase, speed * speed));
    const input = clamp(steering, -1, 1);
    const target = -input * (training ? 1 : 0.72 + 0.28 * input * input) * maxAngle;
    const rate = target === 0 ? 9 : 6;
    const change = (target - angle) * (1 - Math.exp(-rate * dt));
    angle += clamp(change, -steeringRate * dt, steeringRate * dt);
    // Ackermann geometry: both front wheels turn around a common point on the rear axle.
    const curvature = Math.tan(angle) / spec.wheelbase;
    const brakeImpulse = clamp(brake, 0, 1) * mass * 10 * brakeStrength * dt;
    const velocity = body.linvel();
    const planarSpeed = Math.hypot(velocity.x, velocity.z);
    // Limit wheel force by launch torque and available power (P = F v).
    const forceLimit = Math.min(mass * acceleration, wheelPowerW / Math.max(1, planarSpeed));
    const { forward, lateral } = longitudinal(body);
    const yawRate = body.angvel().y;
    const requested = gearbox.update(forward, brake > 0 ? 0 : clamp(throttle, -1, 1), dt);
    const driveForce = clamp(requested, -forceLimit, forceLimit) * torqueScale;
    let rolling = 0;
    for (let i = 0; i < 4; i++) {
      const tyre = tyres[i];
      const grip = (GRIP[surfaces[i]] ?? 1) * frictionFactor(tyre, wetness) * gripScale;
      controller.setWheelSuspensionStiffness(i, stiffness * (1 - 0.55 * tyre.suspensionDamage));
      const surface = terrain[surfaces[i]] ?? terrain.asphalt;
      if (surfaces[i]) rolling += (surface.resistance + 1.2 * tyre.wheelDamage + wetness * 0.08) / 4;
      controller.setWheelFrictionSlip(i, 1.6 * grip);
      controller.setWheelSideFrictionStiffness(i, grip);
      const [lateralOffset, , axle] = spec.wheels[i].centre;
      const wheelAngle = Math.atan2(spec.wheelbase * curvature, 1 - lateralOffset * curvature);
      const steer = i < 2 ? wheelAngle * (1 - 0.4 * tyre.suspensionDamage) + tyre.toeRad : 0;
      controller.setWheelSteering(i, steer);
      // Use the last suspension sample. An unloaded wheel cannot transmit force.
      const load = surfaces[i] ? Math.max(0, controller.wheelSuspensionForce(i)) : 0;
      const traction = peakFriction * grip * load;
      controller.setWheelEngineForce(i, clamp(driveForce * surface.drive / 4, -traction, traction));
      const axleShare = i < 2 ? frontBrakeShare : 1 - frontBrakeShare;
      const braking = brakeImpulse * axleShare / 2;
      controller.setWheelBrake(i, Math.min(braking, traction * dt));
      const vx = lateral + yawRate * axle;
      const vz = forward - yawRate * lateralOffset;
      const demand = driveForce * surface.drive / 4 - Math.sign(vz) * braking / dt;
      updateTyre(tyre, vz * Math.cos(steer) + vx * Math.sin(steer),
        vx * Math.cos(steer) - vz * Math.sin(steer), demand, traction, ambientC, wetness);
    }
    // Quadratic air resistance, applied at the centre of mass. No persistent forces on reset.
    const rollingDrag = mass * rolling / Math.max(1, planarSpeed);
    const drag = -(0.5 * 1.225 * (288.15 / (273.15 + ambientC)) * dragArea * planarSpeed + rollingDrag) * dt;
    body.applyImpulse({ x: drag * velocity.x, y: 0, z: drag * velocity.z }, true);
    controller.updateVehicle(dt);
    sampleSurfaces();
  }
  return { id, tyres, powertrain: gearbox, body, controller, collider, update, reset, surfaces, sampleSurfaces, spec, com, loadedLength };
}
