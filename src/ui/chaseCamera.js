import { Vector3 } from 'three';

const CAMERA = Object.freeze({
  distance: 8.5,
  height: 3.4,
  lookAhead: 5,
  lookHeight: 1.1,
  // How quickly the camera's heading follows the car's heading. Higher is snappier.
  headingSmoothing: 6,
  fieldOfView: 58,
  near: 0.1,
});

/** Low, close view over the rear bumper: the car fills more of the frame and the road rushes past. */
export const BUMPER_CAMERA = Object.freeze({ ...CAMERA, distance: 5.2, height: 0.85, lookAhead: 6, lookHeight: 0.55 });

const damping = (rate, dt) => 1 - Math.exp(-rate * dt);

/**
 * Third-person camera that stays behind the car on every bend.
 * The heading follows the car with frame-rate independent smoothing, so the car
 * stays framed from behind and the turn never jumps.
 */
export function createChaseCamera(camera, settings = CAMERA) {
  const target = new Vector3();
  let heading;
  camera.fov = settings.fieldOfView;
  camera.near = settings.near;
  camera.updateProjectionMatrix();

  // dt <= 0 means a snap: jump straight to the car's heading (used when switching views).
  function follow({ position, yaw }, dt) {
    if (heading == null || dt <= 0) heading = yaw;
    const difference = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading));
    heading += difference * damping(settings.headingSmoothing, dt);
    const x = Math.sin(heading);
    const z = Math.cos(heading);
    camera.position.set(
      position.x - x * settings.distance,
      position.y + settings.height,
      position.z - z * settings.distance,
    );
    target.set(
      position.x + x * settings.lookAhead,
      position.y + settings.lookHeight,
      position.z + z * settings.lookAhead,
    );
    camera.lookAt(target);
  }

  return { snap: (pose) => follow(pose, 0), update: follow };
}
