import { Box3, Group, Mesh, Quaternion, Vector3 } from 'three';
import { createBodyDamage } from './bodyDamage.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createCarLights } from './lights.js';
import { mergeStaticMeshes } from './mergeMeshes.js';
import { dequantizeScene } from './dequantize.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// Meshes that are looked up by name after loading (wheels, brake lamp), so they must not be merged.
const MERGE_KEEP = {
  porsche: new Set(['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR', 'Window_Geo_lodA_RED_GLASS_0']),
};

// Interior steering-wheel meshes per car. The wheel spins in its own plane, whose normal is the car's
// Z axis. A positive turn of the front wheels (steering left) turns the rim the same way.
const STEERING_WHEEL = {
  g63: ['Object_455'],
};
const STEERING_RATIO = 1;
// Visual body roll: the body leans out of a corner in proportion to lateral acceleration
// (speed times yaw rate). It is drawn only; the physics never reads it.
const BODY_ROLL = Object.freeze({ radPerAccel: 0.006, maxRad: 0.06 });
const ROLL_AXIS = new Vector3(0, 0, 1);

/** Lean angle in radians for a planar speed (m/s) and yaw rate (rad/s). Positive leans the left side up. */
export function bodyRollRadians(speed, yawRate) {
  const lateral = speed * yawRate;
  return Math.max(-BODY_ROLL.maxRad, Math.min(BODY_ROLL.maxRad, lateral * BODY_ROLL.radPerAccel));
}
const STEERING_AXIS = new Vector3(0, 0, -1);

export async function loadCarScene(id) {
  // The game loads meshopt-compressed copies. The originals in assets/cars/ are for the tools and tests.
  const url = new URL(`../../assets/cars/web/${id}.glb`, import.meta.url);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url.href);
  dequantizeScene(scene);
  return MERGE_KEEP[id] ? mergeStaticMeshes(scene, MERGE_KEEP[id]) : scene;
}

// Frees the GPU buffers and textures of a car scene that is no longer shown. The panel copies a
// car keeps for its damage are separate, so they survive.
export function disposeCarScene(scene) {
  scene.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry?.dispose();
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!material) continue;
      for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
      material.dispose();
    }
  });
}

export async function loadCarModel(vehicle) {
  return bindCarModel(await loadCarScene(vehicle.id), vehicle);
}

// Use the exported rest geometry for rigid parts. The R34 has a skeletal rig
// whose bone transforms would otherwise override the wheel pivots.
export function bindCarModel(scene, { id, spec, com, body, controller, loadedLength, burnoutAngle = () => 0 }, panels = new Map()) {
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
  const lights = createCarLights(id, spec, com, root, model);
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
  // Steering wheel: a pivot at the centre of its meshes, so it can spin in place.
  let steeringWheel = null;
  const steeringParts = (STEERING_WHEEL[id] ?? []).map((name) => model.getObjectByName(name)).filter(Boolean);
  if (steeringParts.length) {
    root.updateMatrixWorld(true);
    const bounds = new Box3();
    for (const part of steeringParts) bounds.expandByObject(part);
    steeringWheel = new Group();
    steeringWheel.position.copy(bounds.getCenter(new Vector3()));
    root.add(steeringWheel);
    for (const part of steeringParts) steeringWheel.attach(part);
  }
  // Interpolate from the last fixed step, never from the previous rendered frame.
  const previousPosition = new Vector3();
  const previousRotation = new Quaternion();
  const previousWheels = wheels.map(() => new Vector3());
  const rollQuaternion = new Quaternion();
  function capture() {
    previousPosition.copy(body.translation());
    previousRotation.copy(body.rotation());
    previousWheels.forEach((state, i) => {
      state.set(controller.wheelRotation(i) + burnoutAngle(i), controller.wheelSteering(i), controller.wheelSuspensionLength(i));
    });
  }
  capture();
  function sync(alpha = 1) {
    root.position.copy(body.translation()).lerp(previousPosition, 1 - alpha);
    root.quaternion.copy(body.rotation()).slerp(previousRotation, 1 - alpha);
    const velocity = body.linvel();
    rollQuaternion.setFromAxisAngle(ROLL_AXIS, bodyRollRadians(Math.hypot(velocity.x, velocity.z), body.angvel().y));
    root.quaternion.multiply(rollQuaternion);
    wheels.forEach((wheel, i) => {
      const previous = previousWheels[i];
      const length = previous.z + alpha * (controller.wheelSuspensionLength(i) - previous.z);
      wheel.position.y = spec.wheels[i].radius - com + loadedLength - length;
      wheel.rotation.set(
        previous.x + alpha * (controller.wheelRotation(i) + burnoutAngle(i) - previous.x),
        previous.y + alpha * (controller.wheelSteering(i) - previous.y), 0, 'YXZ',
      );
    });
    if (steeringWheel) {
      const steer = previousWheels[0].y + alpha * (controller.wheelSteering(0) - previousWheels[0].y);
      steeringWheel.quaternion.setFromAxisAngle(STEERING_AXIS, STEERING_RATIO * steer);
    }
  }
  function setCockpit(enabled) {
    for (const panel of glass) panel.visible = !enabled;
  }
  const bodyDamage = createBodyDamage(model, panels);
  return { id, com, root, wheels, steeringWheel, lights, capture, sync, setCockpit, bodyDamage };
}
