import { Box2, BoxGeometry, Color, InstancedMesh, MeshStandardMaterial, Object3D, Vector2 } from 'three';
import R from '@dimforge/rapier3d-compat';
import manifest from '../../tools/config/collisionManifest.json' with { type: 'json' };
import { TRACK } from '../config.js';
import { VOID_BARRIER } from '../physics/voidBarriers.js';

// The render mesh continues onto the closed public road beyond La Source.
// The cut follows triangle edges, so a panel can straddle the rectangular exclusion.
const spur = manifest.regions.find(region => region.id === 'north-spur');
const boundary = new Box2().setFromPoints(spur.polygon.map(([x, z]) =>
  new Vector2(x, z).multiplyScalar(TRACK.metresPerSourceUnit)));
const PANEL_WIDTH_M = 2;
const BASE_HEIGHT_M = 0.22;
const BLOCK_HEIGHT_M = 1.15;
const RAIL_SIZE_M = 0.08;
const PAINT = [0xd32621, 0xf3f1e6];
const STEEL = 0x505963;
const CONCRETE = 0x888986;

export function createRoadClosure(world, walls) {
  const parts = [];
  const transform = new Object3D();
  for (const [handle, type] of walls) {
    if (type !== VOID_BARRIER.impactType) continue;
    const collider = world.getCollider(handle);
    if (collider.shapeType() !== R.ShapeType.Cuboid) continue;
    const centre = collider.translation();
    const rotation = collider.rotation();
    const half = collider.halfExtents();
    const ends = [-half.x, half.x].map(x => new Vector2(
      centre.x + x * (1 - 2 * rotation.y ** 2),
      centre.z - x * 2 * rotation.w * rotation.y,
    ));
    // Only mark panels crossing the circuit-facing lip. Distant terrain edges
    // can have large bounding boxes that overlap the spur without touching it.
    if (!ends.some(end => boundary.containsPoint(end))) continue;
    if (!ends.some(end => end.y > boundary.max.y && end.x >= boundary.min.x && end.x <= boundary.max.x)) continue;

    // Use the physical footprint and ground level, including the buried foundation.
    const ground = centre.y - half.y + VOID_BARRIER.belowMetres;
    const length = half.x * 2;
    const depth = half.z * 2;
    const height = VOID_BARRIER.heightMetres;
    function box(x, bottom, width, rise, thickness, colour) {
      transform.quaternion.copy(rotation);
      transform.position.set(centre.x, ground + bottom + rise / 2, centre.z);
      transform.translateX(x);
      transform.scale.set(width, rise, thickness);
      transform.updateMatrix();
      parts.push({ matrix: transform.matrix.clone(), colour });
    }

    box(0, -VOID_BARRIER.belowMetres, length, VOID_BARRIER.belowMetres + BASE_HEIGHT_M, depth, CONCRETE);
    const count = Math.ceil(length / PANEL_WIDTH_M);
    const width = length / count;
    for (let i = 0; i < count; i++) {
      const left = i * width - half.x;
      box(left + width / 2, BASE_HEIGHT_M, width, BLOCK_HEIGHT_M - BASE_HEIGHT_M, depth, PAINT[i % PAINT.length]);
      box(left + RAIL_SIZE_M / 2, BLOCK_HEIGHT_M, RAIL_SIZE_M, height - BLOCK_HEIGHT_M, RAIL_SIZE_M, STEEL);
    }
    box(half.x - RAIL_SIZE_M / 2, BLOCK_HEIGHT_M, RAIL_SIZE_M, height - BLOCK_HEIGHT_M, RAIL_SIZE_M, STEEL);
    for (const top of [(height + BLOCK_HEIGHT_M) / 2, height]) {
      box(0, top - RAIL_SIZE_M, length, RAIL_SIZE_M, RAIL_SIZE_M, STEEL);
    }
  }
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), parts.length);
  mesh.name = 'La Source road closure';
  mesh.castShadow = mesh.receiveShadow = true;
  parts.forEach(({ matrix, colour }, index) => {
    mesh.setMatrixAt(index, matrix);
    mesh.setColorAt(index, new Color(colour));
  });
  return mesh;
}
