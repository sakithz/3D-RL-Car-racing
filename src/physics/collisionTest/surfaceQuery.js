import { Vector3 } from 'three';
import { DRIVABLE_GROUPS, collisionGroupOf, collisionMeshName, surfaceOf } from '../../track/collisionGroups.js';

/** Side of a square cell in the lookup grid, in metres. */
const CELL_SIZE = 8;
/**
 * A point this close outside a triangle edge still counts as inside, so shared edges leave no
 * hairline gap. Vertices hundreds of metres from the origin are float32, accurate to about 0.1 mm.
 */
const EDGE_TOLERANCE = 1e-4;

/**
 * Every triangle of the collision scene, in world space (metres).
 * @param {import('three').Object3D} scene the loaded track-collision.glb
 * @returns {{ a: number[], b: number[], c: number[], group: string, node: string }[]}
 */
export function collectTriangles(scene) {
  scene.updateMatrixWorld(true);
  const triangles = [];
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { position } = mesh.geometry.attributes;
    const index = mesh.geometry.index;
    const corner = (i) => new Vector3().fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld).toArray();
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      triangles.push({
        a: corner(i),
        b: corner(i + 1),
        c: corner(i + 2),
        group: collisionGroupOf(mesh),
        surface: surfaceOf(collisionMeshName(mesh)),
        node: collisionMeshName(mesh),
      });
    }
  });
  return triangles;
}

/** Height of the triangle's plane above (x, z), or null when (x, z) is outside it. */
function heightInTriangle({ a, b, c }, x, z) {
  const determinant = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(determinant) < 1e-12) return null;
  const wa = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / determinant;
  const wb = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / determinant;
  const wc = 1 - wa - wb;
  if (wa < -EDGE_TOLERANCE || wb < -EDGE_TOLERANCE || wc < -EDGE_TOLERANCE) return null;
  return wa * a[1] + wb * b[1] + wc * c[1];
}

/** Unit normal of a triangle (pointing up when it is wound counter-clockwise seen from above). */
export function triangleNormal({ a, b, c }) {
  const u = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const v = new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  return u.cross(v).normalize();
}

/**
 * Independent record of where the ground is, used to judge the physics.
 * It reads the triangles directly and does not use Rapier.
 * @param {object[]} allTriangles from collectTriangles
 * @param {Set<string>} [groups] groups that count as ground; walls never do. Defaults to road and pit lane.
 */
export function createSurfaceIndex(allTriangles, groups = DRIVABLE_GROUPS) {
  // Walls are not ground: the height only comes from the groups given.
  const triangles = allTriangles.filter((triangle) => groups.has(triangle.group));
  const cells = new Map();
  const cellKey = (column, row) => `${column},${row}`;
  triangles.forEach((triangle, id) => {
    const xs = [triangle.a[0], triangle.b[0], triangle.c[0]];
    const zs = [triangle.a[2], triangle.b[2], triangle.c[2]];
    for (let column = Math.floor(Math.min(...xs) / CELL_SIZE); column <= Math.floor(Math.max(...xs) / CELL_SIZE); column++) {
      for (let row = Math.floor(Math.min(...zs) / CELL_SIZE); row <= Math.floor(Math.max(...zs) / CELL_SIZE); row++) {
        const key = cellKey(column, row);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(id);
      }
    }
  });

  return {
    triangles,
    /**
     * Highest surface at or below `maxHeight` above (x, z), or null if the
     * point is not over any road triangle.
     * @returns {{ height: number, triangle: object } | null}
     */
    surfaceAt(x, z, maxHeight = Infinity) {
      let best = null;
      for (const id of cells.get(cellKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE))) ?? []) {
        const height = heightInTriangle(triangles[id], x, z);
        if (height !== null && height <= maxHeight && (best === null || height > best.height)) {
          best = { height, triangle: triangles[id] };
        }
      }
      return best;
    },
  };
}
