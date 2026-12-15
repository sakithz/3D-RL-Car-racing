import { Euler, Quaternion, Vector3 } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createChaseCamera } from './chaseCamera.js';

// Eye offsets in metres above the axle midpoint, aligned with each model's steering wheel.
const seats = {
  r34: new Vector3(-0.36, 1.055, -0.16),
  g63: new Vector3(0.43, 1.65, -0.17),
};
const lookForward = new Quaternion().setFromEuler(new Euler(-0.105, Math.PI, 0, 'YXZ'));

const LOOK_PITCH_LIMIT = 1.3;
const LOOK_SPEED = 0.005;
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

export function createDrivingCamera(camera, canvas, getCar) {
  const chase = createChaseCamera(camera);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.minDistance = 4;
  orbit.maxDistance = 24;
  orbit.maxPolarAngle = Math.PI / 2 - 0.09;
  const centre = new Vector3();
  const delta = new Vector3();
  let inspecting = false;
  let cockpit = false;
  let snapNext = false;
  // Head turn inside the cockpit, changed by dragging with the mouse.
  const look = { yaw: 0, pitch: 0 };
  let dragFrom = null;
  const button = document.getElementById('camera-toggle');
  button.hidden = false;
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
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  function setCockpit(enabled) {
    cockpit = enabled;
    document.body.classList.toggle('cockpit', enabled);
    document.body.classList.remove('cockpit-away');
    inspecting = false;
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
  // Orbiting (drag, trackpad or scroll) only holds while the input is held. Without this,
  // the camera stops following the car's heading and a bend swings it to the side of the car.
  orbit.addEventListener('start', () => {
    inspecting = true;
  });
  orbit.addEventListener('end', () => {
    inspecting = false;
  });
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.code === 'KeyF') setCockpit(false);
    if (event.code === 'KeyI') setCockpit(!cockpit);
  });
  return function update(dt, snap = false) {
    const view = getCar();
    view.setCockpit(cockpit);
    if (cockpit) {
      setDriverPose(camera, view, look);
      // The meters are fixed to the screen, so only show them while the head faces the dash.
      const turned = Math.abs(Math.atan2(Math.sin(look.yaw), Math.cos(look.yaw))) > DASH_VIEW_YAW;
      const tilted = Math.abs(look.pitch) > DASH_VIEW_PITCH;
      document.body.classList.toggle('cockpit-away', turned || tilted);
      return;
    }
    centre.copy(view.root.position);
    const q = view.root.quaternion;
    const yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    if (inspecting) {
      camera.position.add(delta.subVectors(centre, orbit.target));
      orbit.target.copy(centre);
      orbit.update();
    } else {
      orbit.target.copy(centre);
      const target = { position: centre, yaw };
      if (snap || snapNext) chase.snap(target);
      else chase.update(target, dt);
      snapNext = false;
    }
  };
}
