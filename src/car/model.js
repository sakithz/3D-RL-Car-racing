import { Group, Mesh, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export async function loadCarScene(id) {
  const url = new URL(`../../assets/cars/${id}.glb`, import.meta.url);
  const { scene } = await new GLTFLoader().loadAsync(url.href);
  return scene;
}

export async function loadCarModel(vehicle) {
  return bindCarModel(await loadCarScene(vehicle.id), vehicle);
}

// Use the exported rest geometry for rigid parts. The R34 has a skeletal rig
// whose bone transforms would otherwise override the wheel pivots.
export function bindCarModel(scene, { id, spec, com, body, controller, loadedLength }) {
  const glass = [];
  const root = new Group();
  const model = new Group();
  root.add(model);
  model.scale.setScalar(spec.scale);
  model.rotation.x = spec.rotateX;
  model.position.fromArray(spec.origin).multiplyScalar(-spec.scale);
  model.position.y -= com;
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const part = new Mesh(node.geometry, node.material);
    part.name = node.name;
    // The windshield overlays are tinted for exterior viewing and obscure the road inside.
    if (/^(GlassLivery|IntWindows|ExtWindowsGlass_0)/.test(part.material.name)) glass.push(part);
    if (part.material.transparent) part.material.depthWrite = false;
    part.castShadow = !node.material.transparent;
    part.receiveShadow = true;
    part.applyMatrix4(node.matrixWorld);
    model.add(part);
  });
  const wheels = spec.wheels.map(({ centre, meshes }) => {
    const pivot = new Group();
    pivot.position.fromArray(centre);
    pivot.position.y -= com;
    root.add(pivot);
    for (const name of meshes) {
      const part = model.getObjectByName(name);
      if (!part) throw new Error('Missing wheel mesh ' + name);
      pivot.attach(part);
    }
    return pivot;
  });
  // Interpolate from the last fixed step, never from the previous rendered frame.
  const previousPosition = new Vector3();
  const previousRotation = new Quaternion();
  const previousWheels = wheels.map(() => new Vector3());
  function capture() {
    previousPosition.copy(body.translation());
    previousRotation.copy(body.rotation());
    previousWheels.forEach((state, i) => {
      state.set(controller.wheelRotation(i), controller.wheelSteering(i), controller.wheelSuspensionLength(i));
    });
  }
  capture();
  function sync(alpha = 1) {
    root.position.copy(body.translation()).lerp(previousPosition, 1 - alpha);
    root.quaternion.copy(body.rotation()).slerp(previousRotation, 1 - alpha);
    wheels.forEach((wheel, i) => {
      const previous = previousWheels[i];
      const length = previous.z + alpha * (controller.wheelSuspensionLength(i) - previous.z);
      wheel.position.y = spec.wheels[i].radius - com + loadedLength - length;
      wheel.rotation.set(
        previous.x + alpha * (controller.wheelRotation(i) - previous.x),
        previous.y + alpha * (controller.wheelSteering(i) - previous.y), 0, 'YXZ',
      );
    });
  }
  function setCockpit(enabled) {
    for (const panel of glass) panel.visible = !enabled;
  }
  return { id, com, root, wheels, capture, sync, setCockpit };
}
