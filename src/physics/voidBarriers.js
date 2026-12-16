/**
 * Invisible barriers along ground edges that border empty space. The terrain model has holes
 * beside the road and a hard outer edge; without a barrier a car that drives over the edge falls
 * to the catch-all and is reset. A barrier stops it on the edge instead.
 */

/** Barrier size (metres). It rises from just below the edge to HEIGHT above it. */
export const VOID_BARRIER = Object.freeze({
  heightMetres: 3,
  belowMetres: 1,
  depthMetres: 0.5,
  /** How far beyond an edge (metres) the outer side is tested for ground. */
  probeMetres: 1.5,
  /** Edges shorter than this (metres) are seams, not real edges. */
  minLengthMetres: 0.05,
  /** Impact-surface type recorded for each edge barrier, the same as a boundary wall. */
  impactType: 'wall',
});

/** Corner key rounded to 1 cm, so shared corners of neighbouring triangles match. */
const cornerKey = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`;

/**
 * Boundary edges of a set of ground triangles: edges used by exactly one triangle.
 * Each carries the horizontal unit normal that points away from its triangle, and the edge midpoint.
 * @param {number[][][]} triangles each triangle is three [x, y, z] corners
 * @returns {{ a: number[], b: number[], midpoint: number[], outward: { x: number, z: number }, length: number }[]}
 */
export function boundaryEdges(triangles) {
  const uses = new Map();
  const keyOf = (p, q) => {
    const a = cornerKey(p);
    const b = cornerKey(q);
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };
  for (const [a, b, c] of triangles) {
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = keyOf(p, q);
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const edges = [];
  for (const [a, b, c] of triangles) {
    for (const [p, q, opposite] of [[a, b, c], [b, c, a], [c, a, b]]) {
      if (uses.get(keyOf(p, q)) !== 1) continue;
      const ex = q[0] - p[0];
      const ez = q[2] - p[2];
      const length = Math.hypot(ex, ez);
      if (length < VOID_BARRIER.minLengthMetres) continue;
      // Perpendicular to the edge in plan, on the side away from the triangle's third corner.
      let nx = -ez / length;
      let nz = ex / length;
      const towardsOpposite = (opposite[0] - p[0]) * nx + (opposite[2] - p[2]) * nz;
      if (towardsOpposite > 0) {
        nx = -nx;
        nz = -nz;
      }
      edges.push({
        a: p,
        b: q,
        midpoint: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2],
        outward: { x: nx, z: nz },
        length,
      });
    }
  }
  return edges;
}

/**
 * The edges that need a barrier: those whose outer side has no ground.
 * @param {ReturnType<typeof boundaryEdges>} edges
 * @param {(x: number, z: number) => boolean} hasGroundAt true when the spot has ground under it
 */
export function edgesNeedingBarrier(edges, hasGroundAt) {
  return edges.filter(({ midpoint, outward }) => {
    const { probeMetres } = VOID_BARRIER;
    return !hasGroundAt(midpoint[0] + outward.x * probeMetres, midpoint[2] + outward.z * probeMetres);
  });
}

/**
 * Adds one fixed cuboid barrier per edge. Each barrier is aligned with its edge and sits just past it on
 * the void side, so the car is stopped at the edge and does not fall. When `walls` is given, every
 * barrier collider is registered there as a wall surface, so impacts report wallHit and wall damage.
 * @param {object} R initialised Rapier module
 * @param {object} world Rapier world
 * @param {ReturnType<typeof boundaryEdges>} edges edges that need a barrier
 * @param {Map<number, string>} [walls] collider handle to impact surface type, from addSpa
 * @returns {Map<number, string> | undefined} the walls map that was updated, for convenience
 */
export function addVoidBarriers(R, world, edges, walls) {
  const { heightMetres, belowMetres, depthMetres, impactType } = VOID_BARRIER;
  for (const { a, b, midpoint, outward, length } of edges) {
    // Local +X of the cuboid runs along the edge: rotation about Y by atan2(-dz, dx).
    const ex = (b[0] - a[0]) / length;
    const ez = (b[2] - a[2]) / length;
    const yaw = Math.atan2(-ez, ex);
    const halfY = (heightMetres + belowMetres) / 2;
    const centreY = midpoint[1] + (heightMetres - belowMetres) / 2;
    const desc = R.ColliderDesc.cuboid(length / 2, halfY, depthMetres / 2)
      .setTranslation(midpoint[0] + outward.x * depthMetres / 2, centreY, midpoint[2] + outward.z * depthMetres / 2)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    const collider = world.createCollider(desc);
    walls?.set(collider.handle, impactType);
  }
  return walls;
}
