import { Vector3 } from 'three';

const CAMERA = Object.freeze({
  distance: 8.5,
  height: 3.4,
  lookAhead: 5,
  lookHeight: 1.1,
  positionSmoothing: 7,
  targetSmoothing: 10,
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
  const desiredPosition = new Vector3();
  const desiredTarget = new Vector3();
  const target = new Vector3();
  let initialised = false;

  camera.fov = CAMERA.fieldOfView;
  camera.near = CAMERA.near;
  camera.updateProjectionMatrix();

  function computeDesired({ position, yaw }) {
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);
    desiredPosition.set(
      position.x - forwardX * CAMERA.distance,
      position.y + CAMERA.height,
      position.z - forwardZ * CAMERA.distance,
    );
    desiredTarget.set(
      position.x + forwardX * CAMERA.lookAhead,
      position.y + CAMERA.lookHeight,
      position.z + forwardZ * CAMERA.lookAhead,
    );
  }

  return {
    /** Jump straight to the chase pose, e.g. after spawning or a reset. */
    snap(pose) {
      computeDesired(pose);
      camera.position.copy(desiredPosition);
      target.copy(desiredTarget);
      camera.lookAt(target);
      initialised = true;
    },

    /** @param {{ position: Vector3, yaw: number }} pose */
    update(pose, dt) {
      computeDesired(pose);
      if (!initialised) {
        this.snap(pose);
        return;
      }
      const positionAlpha = dt > 0 ? damping(CAMERA.positionSmoothing, dt) : 1;
      const targetAlpha = dt > 0 ? damping(CAMERA.targetSmoothing, dt) : 1;
      camera.position.lerp(desiredPosition, positionAlpha);
      target.lerp(desiredTarget, targetAlpha);
      camera.lookAt(target);
    },
  };
}
