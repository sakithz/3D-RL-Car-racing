/**
 * Turns wall triangles into plan-view line segments where a car would hit them: each triangle is
 * sliced by a horizontal plane a little above the road surface next to it.
 */

function roadHeightNear(x, z, heightAt, searchM) {
  for (let radius = 0; radius <= searchM; radius++) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const height = heightAt(x + dx * radius, z + dz * radius);
      if (height !== null) return height;
    }
  }
  return null;
}

function slice(triangle, y) {
  const points = [];
  for (let i = 0; i < 3; i++) {
    const p = triangle[i];
    const q = triangle[(i + 1) % 3];
    if ((p[1] < y) === (q[1] < y)) continue;
    const t = (y - p[1]) / (q[1] - p[1]);
    points.push([p[0] + t * (q[0] - p[0]), p[2] + t * (q[2] - p[2])]);
  }
  return points.length === 2 ? points : null;
}

/**
 * @param {number[][][]} wallTriangles each triangle is three [x, y, z] points, in metres
 * @param {(x: number, z: number) => number | null} roadHeightAt
 * @param {{ sliceHeightM: number, roadSearchM: number }} options
 * @returns {number[][][]} segments, each [[x, z], [x, z]]
 */
export function barrierSegments(wallTriangles, roadHeightAt, { sliceHeightM, roadSearchM }) {
  const segments = [];
  for (const triangle of wallTriangles) {
    const x = (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3;
    const z = (triangle[0][2] + triangle[1][2] + triangle[2][2]) / 3;
    const road = roadHeightNear(x, z, roadHeightAt, roadSearchM);
    if (road === null) continue;
    const segment = slice(triangle, road + sliceHeightM);
    if (segment) segments.push(segment);
  }
  return segments;
}
