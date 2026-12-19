import { Box3, Color, DirectionalLight, HemisphereLight, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const MAX_VISUAL_FRAME_SECONDS = 0.1;
const SKY_COLOUR = 0x9fc4e8;
const CAMERA_FIELD_OF_VIEW = 50;
/** Camera far plane as a multiple of the model's largest dimension. */
const FAR_PLANE_FACTOR = 5;
const NEAR_PLANE_FACTOR = 0.0005;
/** Starting camera offset from the model centre, as multiples of its largest dimension. */
const CAMERA_HEIGHT_FACTOR = 1.05;
const CAMERA_BACK_FACTOR = 0.6;

/**
 * Viewer scene, lights and render loop.
 * Orbit controls are optional so the same viewer can host the driving camera.
 */
export function createTrackViewer(container, { orbit = true } = {}) {
  const scene = new Scene();
  scene.background = new Color(SKY_COLOUR);

  scene.add(new HemisphereLight(0xffffff, 0x556655, 1.4));
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(0.4, 1, 0.3);
  scene.add(sun, sun.target);

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  container.appendChild(renderer.domElement);

  const camera = new PerspectiveCamera(CAMERA_FIELD_OF_VIEW, 1, 1, 1000);
  const controls = orbit ? new OrbitControls(camera, renderer.domElement) : null;

  function resize() {
    const { clientWidth, clientHeight } = container;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  let frameCallback = null;
  let lastFrameTime = null;
  let updating = false;
  document.addEventListener('visibilitychange', () => { lastFrameTime = null; });
  renderer.setAnimationLoop(async (time) => {
    if (updating || document.hidden) return;
    const elapsed = lastFrameTime === null ? 0 : (time - lastFrameTime) / 1000;
    lastFrameTime = time;
    controls?.update();
    updating = true;
    try {
      // Limit visual interpolation only. The fixed physics clock consumes all visible time.
      await frameCallback?.(Math.min(elapsed, MAX_VISUAL_FRAME_SECONDS), time, elapsed);
      renderer.render(scene, camera);
    } finally {
      updating = false;
    }
  });

  return {
    scene,
    camera,
    renderer,
    // Keep a small shadow map around the moving vehicle instead of covering all of Spa.
    enableDrivingShadows() {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = PCFShadowMap;
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      Object.assign(sun.shadow.camera, { left: -12, right: 12, bottom: -12, top: 12, near: 1, far: 80 });
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.normalBias = 0.018;
      sun.shadow.bias = -0.0002;
      const offset = sun.position.clone().normalize().multiplyScalar(40);
      return (position) => {
        sun.target.position.copy(position);
        sun.position.copy(position).add(offset);
      };
    },
    focusCar(car) {
      camera.near = 0.05;
      camera.far = 5000;
      camera.position.set(-5, 2.2, 6).applyQuaternion(car.quaternion).add(car.position);
      camera.updateProjectionMatrix();
      if (controls) {
        controls.target.copy(car.position);
        controls.target.y += 0.35;
        controls.update();
      } else {
        camera.lookAt(car.position);
      }
    },
    /** Points the camera at an object from above so all of it is in view. */
    frame(object) {
      const bounds = new Box3().setFromObject(object);
      const size = bounds.getSize(new Vector3());
      const centre = bounds.getCenter(new Vector3());
      const largest = Math.max(size.x, size.y, size.z);
      camera.near = largest * NEAR_PLANE_FACTOR;
      camera.far = largest * FAR_PLANE_FACTOR;
      camera.position.copy(centre).add(new Vector3(0, largest * CAMERA_HEIGHT_FACTOR, largest * CAMERA_BACK_FACTOR));
      camera.updateProjectionMatrix();
      if (controls) {
        controls.target.copy(centre);
        controls.update();
      } else {
        camera.lookAt(centre);
      }
    },
    setFrameCallback(callback) {
      frameCallback = callback;
    },
  };
}
