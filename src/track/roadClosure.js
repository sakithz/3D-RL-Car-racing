import { BoxGeometry, Color, InstancedMesh, MeshStandardMaterial, Object3D } from 'three';
import { CLOSURE } from '../physics/roadClosure.js';

const PANEL_WIDTH_M = 2;
const BASE_HEIGHT_M = 0.22;
const BLOCK_HEIGHT_M = 1.15;
const RAIL_SIZE_M = 0.08;
const PAINT = [0xd32621, 0xf3f1e6];
const STEEL = 0x505963;
const CONCRETE = 0x888986;

export function createRoadClosure(closure) {
  const parts = [];
  const transform = new Object3D();
  for (const collider of closure) {
    const centre = collider.translation();
    const rotation = collider.rotation();
    const half = collider.halfExtents();

    // Use the physical footprint and ground level, including the buried foundation.
    const ground = centre.y - half.y + CLOSURE.belowMetres;
    const length = half.x * 2;
    const depth = half.z * 2;
    const height = CLOSURE.heightMetres;
    function box(x, bottom, width, rise, thickness, colour) {
      transform.quaternion.copy(rotation);
      transform.position.set(centre.x, ground + bottom + rise / 2, centre.z);
      transform.translateX(x);
      transform.scale.set(width, rise, thickness);
      transform.updateMatrix();
      parts.push({ matrix: transform.matrix.clone(), colour });
    }

    box(0, -CLOSURE.belowMetres, length, CLOSURE.belowMetres + BASE_HEIGHT_M, depth, CONCRETE);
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
