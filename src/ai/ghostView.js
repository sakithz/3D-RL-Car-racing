import { Group } from 'three';
import measurements from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { tuning } from '../physics/vehicle.js';

/** How the ghost car looks. */
export const GHOST_VIEW_CONFIG = Object.freeze({
  /** Opacity of the ghost's materials, from 0 (invisible) to 1. */
  opacity: 0.4,
  /** The ghost's body tint, as a hex colour. */
  tint: 0x6debb7,
});

/**
 * A translucent copy of a car model that follows a pose. The copy shares geometry with the live car and has its own
 * materials, so tinting it never touches the live car.
 *
 * @param {import('three').Object3D} carScene a loaded car scene (loadCarScene)
 * @param {'porsche' | 'g63'} carId
 */
export function createGhostView(carScene, carId, config = GHOST_VIEW_CONFIG) {
  const root = new Group();
  root.name = 'ai-ghost-car';
  const body = carScene.clone(true);
  const spec = measurements[carId];
  const centreOfMassM = tuning[carId].com;
  if (spec) {
    body.scale.setScalar(spec.scale);
    body.rotation.x = spec.rotateX;
    body.position.fromArray(spec.origin).multiplyScalar(-spec.scale);
  }
  body.position.y -= centreOfMassM;
  const materials = [];
  body.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = false;
    node.material = (Array.isArray(node.material) ? node.material : [node.material]).map((material) => {
      const copy = material.clone();
      copy.transparent = true;
      copy.opacity = config.opacity;
      copy.depthWrite = false;
      copy.color?.setHex(config.tint);
      materials.push(copy);
      return copy;
    });
    if (node.material.length === 1) node.material = node.material[0];
  });
  root.add(body);
  root.visible = false;

  return Object.freeze({
    root,
    show(visible) { root.visible = visible; },
    place({ x, y, z, yaw }) {
      root.position.set(x, y, z);
      root.rotation.set(0, yaw, 0);
    },
    dispose() {
      root.removeFromParent();
      for (const material of materials) material.dispose();
    },
  });
}
