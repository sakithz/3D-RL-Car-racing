import { Box3, Raycaster, Vector3 } from 'three';

const DOWN = new Vector3(0, -1, 0);
const DEFAULT_NORMAL = new Vector3(0, 1, 0);

/**
 * Casts a ray straight down from above the collision mesh to find the road
 * surface under a horizontal position.
 */
export function createGroundSampler(collisionRoot) {
  collisionRoot.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(collisionRoot);
  const origin = new Vector3();
  const raycaster = new Raycaster();
  raycaster.far = bounds.max.y - bounds.min.y + 100;

  function sampleAt(x, z) {
    origin.set(x, bounds.max.y + 20, z);
    raycaster.set(origin, DOWN);
    const hits = raycaster.intersectObject(collisionRoot, true);
    if (hits.length === 0) return null;
    const hit = hits[0];
    const normal = hit.face?.normal
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
      : DEFAULT_NORMAL.clone();
    // Collision meshes may have either winding; the drivable surface always faces up.
    if (normal.y < 0) normal.negate();
    return {
      point: hit.point,
      normal,
    };
  }

  /** Nearest ground height around (x, z), searching a small grid if the exact point misses. */
  function findSpawn(x, z, searchRadius = 16, step = 2) {
    const direct = sampleAt(x, z);
    if (direct) return { ...direct, x, z };
    let best = null;
    for (let radius = step; radius <= searchRadius && !best; radius += step) {
      for (let dx = -radius; dx <= radius; dx += step) {
        for (let dz = -radius; dz <= radius; dz += step) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
          const hit = sampleAt(x + dx, z + dz);
          if (hit) {
            best = { ...hit, x: x + dx, z: z + dz };
            break;
          }
        }
        if (best) break;
      }
    }
    return best;
  }

  return { sampleAt, findSpawn, bounds };
}
