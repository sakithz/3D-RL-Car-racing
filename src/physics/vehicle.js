import R from '@dimforge/rapier3d-compat';
import dimensions from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { GRIP, PHYSICS } from '../config.js';

// Simulation tuning. Body origin is at the mass centre above the axle midpoint.
export const tuning = {
  r34: { mass: 1550, com: 0.42, acceleration: 7, rest: 0.24, dragArea: 0.72, frontBrakeShare: 0.60, brakeStrength: 1.25, lateralLimit: 11.8, steeringRate: 1.7 },
  g63: { mass: 2550, com: 0.64, acceleration: 5, rest: 0.32, dragArea: 1.38, frontBrakeShare: 0.64, lateralLimit: 8.7, steeringRate: 1.6 },
};
// Rapier already limits tyre traction. Keep drive force separate from lateral
// grip so rolling resistance (m/s²) cannot cancel acceleration on gravel.
const terrain = {
  asphalt: { drive: 1, resistance: 0 },
  kerb: { drive: 0.9, resistance: 0.25 },
  grass: { drive: 0.88, resistance: 0.38 },
  gravel: { drive: 0.82, resistance: 0.65 },
};
const dt = PHYSICS.timeStepSeconds;
const stiffness = 42;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function createVehicle(world, id, spawn = { x: 0, y: 0, z: 0, yaw: 0 }) {
  const spec = dimensions[id];
  const { mass, com, acceleration, rest, dragArea, frontBrakeShare, brakeStrength = 1 } = tuning[id];
  const body = world.createRigidBody(
    R.RigidBodyDesc.dynamic()
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setAngularDamping(1.6)
      .setLinearDamping(0.09),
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
  const loadedLength = rest - 9.81 / (4 * stiffness);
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
    body.setTranslation({ x, y: y + com + 0.12, z }, true);
    body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
  reset();
  // Call once before each world.step(). Positive steering turns right.
  function update({ steering = 0, throttle = 0, brake = 0 } = {}) {
    const speed = Math.abs(controller.currentVehicleSpeed());
    // Bicycle model: lateral acceleration = speed² * tan(angle) / wheelbase.
    // Ramp keyboard inputs and allow finer gamepad adjustments near centre.
    const { lateralLimit, steeringRate } = tuning[id];
    const maxAngle = Math.min(0.54, Math.atan2(lateralLimit * spec.wheelbase, speed * speed));
    const input = clamp(steering, -1, 1);
    const target = -input * (0.72 + 0.28 * input * input) * maxAngle;
    const rate = target === 0 ? 9 : 6;
    const change = (target - angle) * (1 - Math.exp(-rate * dt));
    angle += clamp(change, -steeringRate * dt, steeringRate * dt);
    // Ackermann geometry: both front wheels turn around a common point on the rear axle.
    const curvature = Math.tan(angle) / spec.wheelbase;
    const brakeImpulse = clamp(brake, 0, 1) * mass * 10 * brakeStrength * dt;
    let rolling = 0;
    for (let i = 0; i < 4; i++) {
      const grip = GRIP[surfaces[i]] ?? 1;
      const surface = terrain[surfaces[i]] ?? terrain.asphalt;
      rolling += surface.resistance / 4;
      controller.setWheelFrictionSlip(i, 1.6 * grip);
      controller.setWheelSideFrictionStiffness(i, grip);
      const lateralOffset = spec.wheels[i].centre[0];
      const wheelAngle = Math.atan2(spec.wheelbase * curvature, 1 - lateralOffset * curvature);
      controller.setWheelSteering(i, i < 2 ? wheelAngle : 0);
      controller.setWheelEngineForce(i, brake > 0 ? 0 : (clamp(throttle, -1, 1) * mass * acceleration * surface.drive) / 4);
      const axleShare = i < 2 ? frontBrakeShare : 1 - frontBrakeShare;
      controller.setWheelBrake(i, brakeImpulse * axleShare * grip / 2);
    }
    // Quadratic air resistance, applied at the centre of mass. No persistent forces on reset.
    const velocity = body.linvel();
    const planarSpeed = Math.hypot(velocity.x, velocity.z);
    const rollingDrag = mass * rolling / Math.max(1, planarSpeed);
    const drag = -(0.5 * 1.225 * dragArea * planarSpeed + rollingDrag) * dt;
    body.applyImpulse({ x: drag * velocity.x, y: 0, z: drag * velocity.z }, true);
    controller.updateVehicle(dt);
    sampleSurfaces();
  }
  return { id, body, controller, collider, update, reset, surfaces, sampleSurfaces, spec, com, loadedLength };
}
