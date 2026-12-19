import R from '@dimforge/rapier3d-compat';
import { COLLISION_GROUP } from '../track/collisionGroups.js';

// Surveyed vertices of the existing La Source closure's road-facing edge,
// in world metres [x, y, z]. The line runs from the grandstand to the guardrail.
const EDGE = [
  [683.567688, 63.487900, -966.801453],
  [670.728271, 63.485638, -954.626587],
  [656.444580, 63.478855, -960.591370],
];

export const CLOSURE = Object.freeze({ heightMetres: 3, belowMetres: 1, depthMetres: 0.5 });

/** Return exactly the two physical panels for the renderer to draw. */
export function addRoadClosure(world, walls) {
  const { heightMetres, belowMetres, depthMetres } = CLOSURE;
  const halfDepth = depthMetres / 2;
  return EDGE.slice(1).map(([x, y, z], i) => {
    const [startX, startY, startZ] = EDGE[i];
    const dx = x - startX;
    const dz = z - startZ;
    const length = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dz, dx);
    // Put the thickness behind the surveyed face.
    const desc = R.ColliderDesc.cuboid(length / 2, (heightMetres + belowMetres) / 2, halfDepth)
      .setTranslation(
        (startX + x) / 2 - dz / length * halfDepth,
        (startY + y + heightMetres - belowMetres) / 2,
        (startZ + z) / 2 + dx / length * halfDepth,
      )
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    const collider = world.createCollider(desc);
    walls.set(collider.handle, COLLISION_GROUP.WALL);
    return collider;
  });
}
