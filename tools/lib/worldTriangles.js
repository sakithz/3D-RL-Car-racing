/**
 * Transforms a point by a column-major 4x4 matrix (glTF convention).
 * @param {number[]} m
 * @param {ArrayLike<number>} p
 */
function transformPoint(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

/**
 * Triangles of a mesh node with all node transforms applied.
 * @returns {number[][][]} list of triangles, each three [x, y, z] points
 */
export function worldTriangles(node) {
  const world = node.getWorldMatrix();
  const triangles = [];
  for (const primitive of node.getMesh().listPrimitives()) {
    const positions = primitive.getAttribute('POSITION');
    const indices = primitive.getIndices().getArray();
    const points = [];
    const scratch = [0, 0, 0];
    for (let i = 0; i < positions.getCount(); i++) {
      positions.getElement(i, scratch);
      points.push(transformPoint(world, scratch));
    }
    for (let i = 0; i < indices.length; i += 3) {
      triangles.push([points[indices[i]], points[indices[i + 1]], points[indices[i + 2]]]);
    }
  }
  return triangles;
}
