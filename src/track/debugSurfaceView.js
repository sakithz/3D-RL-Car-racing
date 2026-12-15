import { MeshStandardMaterial } from 'three';
import { classifySurface } from './surfaceClassifier.js';
import { SURFACE_COLOURS } from './surfaceColours.js';

function createDebugMaterials() {
  return Object.fromEntries(
    Object.entries(SURFACE_COLOURS).map(([surface, color]) => [
      surface,
      new MeshStandardMaterial({ color, roughness: 1, metalness: 0 }),
    ]),
  );
}

/**
 * Switches every mesh between its real material and a flat colour per
 * surface type, so the surface classification can be checked by eye.
 */
export function createDebugSurfaceView(root) {
  const debugMaterials = createDebugMaterials();
  const entries = [];
  root.traverse((object) => {
    if (!object.isMesh) return;
    const surface = classifySurface(object.material.name);
    entries.push({ mesh: object, original: object.material, debug: debugMaterials[surface] });
  });

  return {
    setEnabled(enabled) {
      for (const { mesh, original, debug } of entries) mesh.material = enabled ? debug : original;
    },
  };
}
