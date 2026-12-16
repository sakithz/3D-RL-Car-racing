import { Euler, Quaternion, Vector3 } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BUMPER_CAMERA, createChaseCamera } from './chaseCamera.js';

// Eye offsets in metres above the axle midpoint, aligned with each model's steering wheel.
const seats = {
  // Left-hand drive. The wheel rim sits about 0.6 m ahead of the eye and the dash top is near 0.9 m,
  // so the eye sits back from the wheel and looks over the dash.
  porsche: new Vector3(0.34, 1.075, -0.235),
  g63: new Vector3(0.43, 1.65, -0.17),
};
const lookForward = new Quaternion().setFromEuler(new Euler(-0.105, Math.PI, 0, 'YXZ'));

const LOOK_PITCH_LIMIT = 1.3;
const LOOK_SPEED = 0.005;
const RETURN_DELAY = 1.25;
const MOVING_KMH = 2;
const DIRECTION_DELAY = 0.15;
// Beyond these head angles the dash is out of view, so the on-screen meters are hidden.
const DASH_VIEW_YAW = 0.6;
const DASH_VIEW_PITCH = 0.35;

/**
 * Places the camera in the driver's seat. `look` turns the head from the car's forward
 * direction: yaw can go all the way round (360°), pitch is limited so the view cannot flip.
 */
export function setDriverPose(camera, car, look = { yaw: 0, pitch: 0 }) {
  camera.quaternion.copy(car.root.quaternion);
  camera.position.copy(seats[car.id]);
  camera.position.y -= car.com;
  camera.position.applyQuaternion(camera.quaternion).add(car.root.position);
  camera.quaternion.multiply(lookForward);
  camera.quaternion.multiply(new Quaternion().setFromEuler(new Euler(look.pitch, look.yaw, 0, 'YXZ')));
}

/** Heading of the car around the vertical axis, from its root quaternion. */
function carYaw(view) {
  const q = view.root.quaternion;
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

export function createDrivingCamera(camera, canvas, getCar) {
  const chase = createChaseCamera(camera);
  const bumper = createChaseCamera(camera, BUMPER_CAMERA);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.minDistance = 4;
  orbit.maxDistance = 24;
  orbit.maxPolarAngle = Math.PI / 2 - 0.09;
  const centre = new Vector3();
  const up = new Vector3(0, 1, 0);
  let previousYaw = 0;
  let inspecting = false;
  let interacting = false;
  let automatic = true;
  let idle = 0;
  let reversing = false;
  let directionTime = 0;
  let cockpit = false;
  let low = false;
  let snapNext = false;
  // Head turn inside the cockpit, changed by dragging with the mouse.
  const look = { yaw: 0, pitch: 0 };
  let dragFrom = null;
  const button = document.getElementById('camera-toggle');
  button.hidden = false;
  const mode = document.getElementById('camera-mode');
  function setAutomatic(enabled) {
    automatic = enabled;
    idle = 0;
    mode.textContent = enabled ? 'Auto camera (T)' : 'Manual camera (T)';
    mode.title = enabled ? 'Switch to Manual to keep the angle you choose' : 'Switch to Auto to follow the direction of travel';
  }
  setAutomatic(true);
  mode.hidden = false;
  function toggleMode() {
    if (low) setLow(false);
    setAutomatic(!automatic);
    // Switching mid-return freezes the current car-relative view immediately.
    if (!automatic && !cockpit && !snapNext) inspecting = true;
    mode.blur?.();
  }
  mode.addEventListener('click', toggleMode);
  canvas.addEventListener('pointerdown', (event) => {
    if (!cockpit) return;
    dragFrom = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!cockpit || !dragFrom) return;
    look.yaw -= (event.clientX - dragFrom.x) * LOOK_SPEED;
    look.pitch = Math.min(LOOK_PITCH_LIMIT, Math.max(-LOOK_PITCH_LIMIT, look.pitch - (event.clientY - dragFrom.y) * LOOK_SPEED));
    dragFrom = { x: event.clientX, y: event.clientY };
  });
  const endDrag = () => {
    dragFrom = null;
    idle = 0;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  function setCockpit(enabled) {
    cockpit = enabled;
    low = false;
    document.body.classList.toggle('cockpit', enabled);
    document.body.classList.remove('cockpit-away');
    inspecting = interacting = false;
    endDrag();
    look.yaw = 0;
    look.pitch = 0;
    orbit.enabled = !enabled;
    camera.near = enabled ? 0.025 : 0.1;
    camera.fov = enabled ? 76 : 58;
    camera.updateProjectionMatrix();
    button.textContent = enabled ? 'Chase (F)' : 'Cockpit (I)';
    snapNext = true;
  }
  button.addEventListener('click', () => setCockpit(!cockpit));
  // Bumper view: a low chase camera. It leaves cockpit and orbit alone until toggled off.
  function setLow(enabled) {
    if (enabled && cockpit) setCockpit(false);
    low = enabled;
    inspecting = interacting = false;
    orbit.enabled = !enabled;
    snapNext = true;
  }
  // Only user input starts an orbit. Tracking the moving car also emits change.
  orbit.addEventListener('start', () => { interacting = true; });
  orbit.addEventListener('change', () => {
    if (interacting) inspecting = true;
  });
  orbit.addEventListener('end', () => {
    interacting = false;
    idle = 0;
  });
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.code === 'KeyT') toggleMode();
    if (event.code === 'KeyF') {
      setAutomatic(true);
      setLow(false);
      setCockpit(false);
    }
    if (event.code === 'KeyI') setCockpit(!cockpit);
    if (event.code === 'KeyC') setLow(!low);
  });
  return function update(dt, snap = false, signedKmh = 0) {
    const view = getCar();
    view.setCockpit(cockpit);
    // Follow actual travel, not the brake key. Keep the last view at a stop
    // and ignore brief rollbacks or velocity spikes after contact.
    const moving = Math.abs(signedKmh) >= MOVING_KMH;
    if (snap) reversing = false;
    if (moving && (signedKmh < 0) !== reversing) {
      directionTime += dt;
      if (directionTime >= DIRECTION_DELAY) {
        reversing = signedKmh < 0;
        directionTime = 0;
      }
    } else directionTime = 0;
    const reverseView = automatic && reversing;
    if (snap || interacting || dragFrom || !moving) idle = 0;
    else idle += dt;
    const recenter = automatic && idle >= RETURN_DELAY;
    if (low && !cockpit) {
      const pose = { position: view.root.position, yaw: carYaw(view), reverse: reverseView };
      if (snap || snapNext) bumper.snap(pose);
      else bumper.update(pose, dt);
      snapNext = false;
      return;
    }
    if (cockpit) {
      if (recenter) {
        const decay = Math.exp(-5 * dt);
        look.yaw = Math.atan2(Math.sin(look.yaw), Math.cos(look.yaw)) * decay;
        look.pitch *= decay;
      }
      setDriverPose(camera, view, look);
      // The meters are fixed to the screen, so only show them while the head faces the dash.
      const turned = Math.abs(Math.atan2(Math.sin(look.yaw), Math.cos(look.yaw))) > DASH_VIEW_YAW;
      const tilted = Math.abs(look.pitch) > DASH_VIEW_PITCH;
      document.body.classList.toggle('cockpit-away', turned || tilted);
      return;
    }
    const yaw = carYaw(view);
    if (snap && automatic) inspecting = false;
    if (inspecting) {
      // Preserve the car-relative orbit, including through bends and resets.
      camera.position.sub(centre).applyAxisAngle(up, yaw - previousYaw).add(view.root.position);
      // Ease toward the car centre during a drag, then hold the chosen framing.
      const lift = (orbit.target.y - centre.y) * (interacting ? Math.exp(-5 * dt) : 1);
      orbit.target.copy(view.root.position);
      orbit.target.y += lift;
      orbit.update();
      if (recenter) {
        chase.resume(view.root.position, yaw, orbit.target, reverseView);
        inspecting = false;
      }
    } else {
      const target = { position: view.root.position, yaw, reverse: reverseView };
      if (snap || snapNext) chase.snap(target);
      else chase.update(target, dt);
      orbit.target.copy(chase.target);
    }
    centre.copy(view.root.position);
    snapNext = false;
    previousYaw = yaw;
  };
}
