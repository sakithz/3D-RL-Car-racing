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
 * Third-person camera that follows the direction of travel.
 * The heading follows the car with frame-rate independent smoothing, so the car
 * stays framed during turns and changes of direction.
 */
export function createChaseCamera(camera, settings = CAMERA) {
  const target = new Vector3();
  let heading;
  let returning = null;
  let facingBack = false;
  const current = { angle: 0, radius: 0, height: 0, aim: 0 };
  // Height where the chase sightline crosses the car. OrbitControls can use
  // this point without snapping the framing on the first drag or scroll.
  const aimHeight = settings.height - settings.distance * (settings.height - settings.lookHeight)
    / (settings.distance + settings.lookAhead);

  function transition(duration) {
    const delta = current.angle - (facingBack ? Math.PI : 0);
    returning = {
      angle: Math.atan2(Math.sin(delta), Math.cos(delta)),
      radius: current.radius, height: current.height, aim: current.aim, duration, elapsed: 0,
    };
  }

  function resume(position, yaw, orbitTarget, reverse = false) {
    const offset = camera.position.clone().sub(position);
    current.angle = Math.atan2(-offset.x, -offset.z) - yaw;
    current.radius = Math.hypot(offset.x, offset.z);
    current.height = offset.y;
    current.aim = orbitTarget.y - position.y;
    heading = yaw;
    facingBack = reverse;
    transition(1.05);
  }
  camera.fov = settings.fieldOfView;
  camera.near = settings.near;
  camera.updateProjectionMatrix();

  // dt <= 0 means a snap: jump straight to the car's heading (used when switching views).
  function follow({ position, yaw, reverse = false }, dt) {
    if (heading == null || dt <= 0) {
      heading = yaw;
      facingBack = reverse;
      returning = null;
    } else if (reverse !== facingBack) {
      // Start from the actual view, even if the driver changes direction mid-swing.
      facingBack = reverse;
      transition(0.85);
    }
    const difference = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading));
    heading += difference * damping(settings.headingSmoothing, dt);
    let angle = reverse ? Math.PI : 0;
    let radius = settings.distance;
    // Lift the reverse view to see past the roof and the rear wing.
    let height = settings.height + (reverse ? 1.1 : 0);
    let aim = aimHeight;
    if (returning) {
      // Interpolate around the car, never through it, even from a head-on view.
      returning.elapsed += dt;
      const t = Math.min(1, returning.elapsed / returning.duration);
      const weight = 1 - t * t * (3 - 2 * t);
      angle += returning.angle * weight;
      radius += (returning.radius - radius) * weight;
      height += (returning.height - height) * weight;
      aim += (returning.aim - aim) * weight;
      if (t === 1) returning = null;
    }
    current.angle = angle;
    current.radius = radius;
    current.height = height;
    current.aim = aim;
    angle += heading;
    camera.position.set(
      position.x - Math.sin(angle) * radius,
      position.y + height,
      position.z - Math.cos(angle) * radius,
    );
    target.copy(position);
    target.y += aim;
    camera.lookAt(target);
  }

  return { target, resume, snap: (pose) => follow(pose, 0), update: follow };
}
