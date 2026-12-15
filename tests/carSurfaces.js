import { BufferAttribute } from 'three';
import R from '@dimforge/rapier3d-compat';
import { COLLISION_SURFACES, SURFACE } from '../src/track/surfaceTypes.js';
import { classifySurface } from '../src/track/surfaceClassifier.js';
import measurements from '../assets/processed/track-measurements.json' with { type: 'json' };

export function addPlane(world) {
  world.createCollider(R.ColliderDesc.cuboid(500, 1, 500).setTranslation(0, -1, 0));
  return { x: 0, y: 0, z: 0, yaw: 0 };
}

// Temporary raw Spa adapter until the team's processed collision GLB arrives.
export function addSpa(world, track) {
  const scale = measurements.metresPerSourceUnit.fromLapLength;
  track.scale.multiplyScalar(scale);
  track.updateMatrixWorld(true);
  const roads = new Set();
  track.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const type = classifySurface(mesh.material.name);
    if (!COLLISION_SURFACES.includes(type)) return;
    const geometry = mesh.geometry;
    const positions = new BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3);
    for (let i = 0; i < positions.count; i++)
      positions.setXYZ(
        i,
        geometry.attributes.position.getX(i),
        geometry.attributes.position.getY(i),
        geometry.attributes.position.getZ(i),
      );
    positions.applyMatrix4(mesh.matrixWorld);
    const indices = geometry.index
      ? new Uint32Array(geometry.index.array)
      : Uint32Array.from({ length: positions.count }, (_, i) => i);
    const collider = world.createCollider(R.ColliderDesc.trimesh(positions.array, indices));
    if (type === SURFACE.ROAD) roads.add(collider.handle);
  });
  world.step();
  const x = 4024 * scale,
    z = 3370 * scale;
  const ray = new R.Ray({ x, y: 2000, z }, { x: 0, y: -1, z: 0 });
  const hit = world.castRay(ray, 4000, true, undefined, undefined, undefined, undefined, (collider) =>
    roads.has(collider.handle),
  );
  if (!hit) throw new Error('No road at Spa spawn');
  return { x, y: 2000 - hit.timeOfImpact, z, yaw: Math.atan2(-0.322, 1) };
}
