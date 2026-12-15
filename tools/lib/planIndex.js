/** Side of a square bucket in the index, in metres. Larger than most triangles, so each triangle lands in few buckets. */
const BUCKET_METRES = 20;
/** Barycentric tolerance: a point this far outside a triangle still counts as inside. */
const INSIDE_TOLERANCE = 1e-6;
/** Triangles flatter than this (plan area, m²) are degenerate and ignored. */
const MIN_PLAN_DETERMINANT = 1e-12;

const bucketOf = (value) => Math.floor(value / BUCKET_METRES);

/**
 * Top-down lookup over triangles in metres (Y up). Answers which triangles cover a
 * point, the height of a triangle there, and the distance from a point to the nearest triangle.
 * @param {number[][][]} triangles each triangle is three [x, y, z] points
 */
export function createPlanIndex(triangles) {
  const buckets = new Map();
  triangles.forEach((triangle, index) => {
    const xs = triangle.map((p) => p[0]);
    const zs = triangle.map((p) => p[2]);
    for (let bx = bucketOf(Math.min(...xs)); bx <= bucketOf(Math.max(...xs)); bx++) {
      for (let bz = bucketOf(Math.min(...zs)); bz <= bucketOf(Math.max(...zs)); bz++) {
        const key = `${bx},${bz}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(index);
      }
    }
  });

  const candidatesNear = (x, z, radius) => {
    const found = new Set();
    const reach = Math.ceil(radius / BUCKET_METRES);
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        for (const index of buckets.get(`${bucketOf(x) + i},${bucketOf(z) + j}`) ?? []) found.add(index);
      }
    }
    return found;
  };

  /** Barycentric weights of (x, z) in triangle `index`, or null if it is not inside. */
  const weightsIn = (index, x, z) => {
    const [a, b, c] = triangles[index];
    const det = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    if (Math.abs(det) < MIN_PLAN_DETERMINANT) return null;
    const w1 = ((b[0] - x) * (c[2] - z) - (c[0] - x) * (b[2] - z)) / det;
    const w2 = ((c[0] - x) * (a[2] - z) - (a[0] - x) * (c[2] - z)) / det;
    const w3 = 1 - w1 - w2;
    if (w1 < -INSIDE_TOLERANCE || w2 < -INSIDE_TOLERANCE || w3 < -INSIDE_TOLERANCE) return null;
    return [w1, w2, w3];
  };

  return {
    /** Indices of the triangles whose plan outline contains (x, z). */
    coveringAt(x, z) {
      return [...candidatesNear(x, z, 0)].filter((index) => weightsIn(index, x, z) !== null);
    },
    /** Height of triangle `index` above (x, z); assumes the point is inside it. */
    heightOn(index, x, z) {
      const weights = weightsIn(index, x, z);
      const [a, b, c] = triangles[index];
      return weights[0] * a[1] + weights[1] * b[1] + weights[2] * c[1];
    },
    /**
     * Plan distance (m) from (x, z) to the nearest triangle, 0 when inside one.
     * Returns Infinity when nothing lies within `limit`.
     */
    distanceTo(x, z, limit) {
      let best = Infinity;
      for (const index of candidatesNear(x, z, limit)) {
        const [a, b, c] = triangles[index];
        if (weightsIn(index, x, z) !== null) return 0;
        best = Math.min(best, segmentDistance(a, b, x, z), segmentDistance(b, c, x, z), segmentDistance(c, a, x, z));
      }
      return best <= limit ? best : Infinity;
    },
  };
}

function segmentDistance(p, q, x, z) {
  const dx = q[0] - p[0];
  const dz = q[2] - p[2];
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[2]) * dz) / lengthSquared));
  return Math.hypot(p[0] + t * dx - x, p[2] + t * dz - z);
}
