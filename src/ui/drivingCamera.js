import { Vector3 } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createChaseCamera } from './chaseCamera.js';

export function createDrivingCamera(camera, canvas) {
  const chase = createChaseCamera(camera);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.minDistance = 4;
  orbit.maxDistance = 24;
  orbit.maxPolarAngle = Math.PI / 2 - 0.09;
  const centre = new Vector3();
  const delta = new Vector3();
  let inspecting = false;
  orbit.addEventListener('start', () => {
    inspecting = true;
  });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyF' && !event.metaKey && !event.ctrlKey) inspecting = false;
  });
  return function update(pose, dt, snap = false) {
    centre.set(pose.x, pose.y, pose.z);
    if (inspecting) {
      camera.position.add(delta.subVectors(centre, orbit.target));
      orbit.target.copy(centre);
      orbit.update();
    } else {
      orbit.target.copy(centre);
      const target = { position: centre, yaw: pose.yaw };
      if (snap) chase.snap(target);
      else chase.update(target, dt);
    }
  };
}
