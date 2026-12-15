const AXIS_NAMES = ['X', 'Y', 'Z'];

/** Area-weighted average of the triangle normals (counter-clockwise = front face). */
function meanNormal(triangles) {
  const sum = [0, 0, 0];
  for (const [a, b, c] of triangles) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    sum[0] += u[1] * v[2] - u[2] * v[1];
    sum[1] += u[2] * v[0] - u[0] * v[2];
    sum[2] += u[0] * v[1] - u[1] * v[0];
  }
  const length = Math.hypot(...sum);
  return sum.map((component) => component / length);
}

/** Smallest box around the triangles. */
export function extentsOf(triangles) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const triangle of triangles) {
    for (const point of triangle) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], point[axis]);
        max[axis] = Math.max(max[axis], point[axis]);
      }
    }
  }
  return { min, max };
}

/**
 * Which way is up for the road surface, after node transforms.
 * @param {number[][][]} roadTriangles world-space road triangles
 */
export function measureOrientation(roadTriangles) {
  const normal = meanNormal(roadTriangles);
  const dominant = normal.reduce((best, value, axis) => (Math.abs(value) > Math.abs(normal[best]) ? axis : best), 0);
  return {
    meanRoadNormal: normal,
    upAxis: `${normal[dominant] >= 0 ? '+' : '-'}${AXIS_NAMES[dominant]}`,
    extents: extentsOf(roadTriangles),
  };
}
