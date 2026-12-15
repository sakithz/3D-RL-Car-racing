import R from '@dimforge/rapier3d-compat';
import dimensions from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { PHYSICS } from '../config.js';

// Simulation tuning. Body origin is at the mass centre above the axle midpoint.
export const tuning = {
  r34: { mass: 1550, com: 0.42, acceleration: 7, rest: 0.24 },
  g63: { mass: 2550, com: 0.64, acceleration: 5, rest: 0.32 },
};
const dt = PHYSICS.timeStepSeconds;
const stiffness = 42;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function createVehicle(world, id, spawn = { x: 0, y: 0, z: 0, yaw: 0 }) {
  const spec = dimensions[id];
  const { mass, com, acceleration, rest } = tuning[id];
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
    const target = (-clamp(steering, -1, 1) * 0.54) / (1 + 0.006 * speed * speed);
    angle += clamp(target - angle, -2 * dt, 2 * dt);
    for (let i = 0; i < 4; i++) {
      controller.setWheelSteering(i, i < 2 ? angle : 0);
      controller.setWheelEngineForce(i, brake > 0 ? 0 : (clamp(throttle, -1, 1) * mass * acceleration) / 4);
      controller.setWheelBrake(i, (clamp(brake, 0, 1) * mass * 10 * dt) / 4);
    }
    controller.updateVehicle(dt);
  }
  return { id, body, controller, collider, update, reset, spec, com, loadedLength };
}
