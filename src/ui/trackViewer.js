import { Box3, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const SKY_COLOUR = 0x9fc4e8;
const CAMERA_FIELD_OF_VIEW = 50;
/** Camera far plane as a multiple of the model's largest dimension. */
const FAR_PLANE_FACTOR = 5;
const NEAR_PLANE_FACTOR = 0.0005;
/** Starting camera offset from the model centre, as multiples of its largest dimension. */
const CAMERA_HEIGHT_FACTOR = 1.05;
const CAMERA_BACK_FACTOR = 0.6;

/** A free-orbit viewer for inspecting the track model. */
export function createTrackViewer(container) {
  const scene = new Scene();
  scene.background = new Color(SKY_COLOUR);

  scene.add(new HemisphereLight(0xffffff, 0x556655, 1.4));
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(0.4, 1, 0.3);
  scene.add(sun);

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  container.appendChild(renderer.domElement);

  const camera = new PerspectiveCamera(CAMERA_FIELD_OF_VIEW, 1, 1, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);

  function resize() {
    const { clientWidth, clientHeight } = container;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    scene,
    focusCar(car) {
      camera.near = 0.05;
      camera.far = 5000;
      camera.position.set(-5, 2.2, 6).applyQuaternion(car.quaternion).add(car.position);
      camera.updateProjectionMatrix();
      controls.target.copy(car.position);
      controls.target.y += 0.35;
      controls.update();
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
      controls.target.copy(centre);
      controls.update();
    },
  };
}
