import { Vector3 } from 'three';

const CAMERA = Object.freeze({
  distance: 8.5,
  height: 3.4,
  lookAhead: 5,
  lookHeight: 1.1,
  headingSmoothing: 9,
  fieldOfView: 58,
  near: 0.1,
});

const damping = (rate, dt) => 1 - Math.exp(-rate * dt);

/**
 * Smooth third-person camera that trails the car along its heading.
 * Uses frame-rate independent exponential smoothing so it feels the same at
 * any refresh rate.
 */
export function createChaseCamera(camera) {
  const target = new Vector3();
  let heading;
  camera.fov = CAMERA.fieldOfView;
  camera.near = CAMERA.near;
  camera.updateProjectionMatrix();

  // Follow translation exactly. Smoothing world positions independently makes the
  // camera catch up to the car in reverse and cuts through it on tight turns.
  function follow({ position, yaw }, dt) {
    if (heading == null || dt <= 0) heading = yaw;
    const difference = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading));
    heading += difference * damping(CAMERA.headingSmoothing, dt);
    const x = Math.sin(heading);
    const z = Math.cos(heading);
    camera.position.set(
      position.x - x * CAMERA.distance,
      position.y + CAMERA.height,
      position.z - z * CAMERA.distance,
    );
    target.set(
      position.x + x * CAMERA.lookAhead,
      position.y + CAMERA.lookHeight,
      position.z + z * CAMERA.lookAhead,
    );
    camera.lookAt(target);
  }

  return { snap: (pose) => follow(pose, 0), update: follow };
}
