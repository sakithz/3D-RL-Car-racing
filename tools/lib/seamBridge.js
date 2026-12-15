import { createPlanIndex } from './planIndex.js';

/** Strips narrower than this (m) are ignored: they are within the weld and rendering error. */
export const SEAM_MIN_GAP = 0.02;
/** Strips wider than this (m) are treated as the real edge of the road, not a seam. */
export const SEAM_MAX_GAP = 0.5;
/** Walk step when measuring a strip (m). */
const WALK_STEP = 0.005;
/**
 * Largest height difference (m) across a seam that is bridged as a ramp. Seams in the model
 * differ by up to about 5 cm where pieces were cut separately. Kerbs are about 0.2 m and are
 * reported as steps, not filled.
 */
export const SEAM_MAX_RAMP = 0.06;

const edgeKey = (p, q) => {
  const a = p.map((v) => Math.round(v * 1000)).join(',');
  const b = q.map((v) => Math.round(v * 1000)).join(',');
  return a < b ? `${a}|${b}` : `${b}|${a}`;
};

/**
 * Boundary edges of the drivable surface: edges used by exactly one drivable triangle.
 * Each entry names its triangle and the corners, in order.
 */
function boundaryEdges(owners) {
  const uses = new Map();
  for (const { triangle } of owners) {
    for (let i = 0; i < 3; i++) {
      const key = edgeKey(triangle[i], triangle[(i + 1) % 3]);
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const edges = [];
  for (const { triangle, owner } of owners) {
    for (let i = 0; i < 3; i++) {
      const a = triangle[i];
      const b = triangle[(i + 1) % 3];
      if (uses.get(edgeKey(a, b)) === 1) edges.push({ a, b, triangle, owner });
    }
  }
  return edges;
}

/** Plan direction perpendicular to a→b, pointing away from the triangle's centre. */
function outwardNormal(a, b, triangle) {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const length = Math.hypot(dx, dz);
  let nx = -dz / length;
  let nz = dx / length;
  const cx = (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3;
  const cz = (triangle[0][2] + triangle[1][2] + triangle[2][2]) / 3;
  if ((cx - a[0]) * nx + (cz - a[2]) * nz > 0) {
    nx = -nx;
    nz = -nz;
  }
  return [nx, nz];
}

/**
 * Walks outward from `point` until another piece's surface is found.
 * @returns {{ distance: number, height: number, owner: object } | null}
 */
function measureStrip(index, ownerOfIndex, point, [nx, nz], ownPiece) {
  for (let distance = WALK_STEP; distance <= SEAM_MAX_GAP + 1e-9; distance += WALK_STEP) {
    const x = point[0] + nx * distance;
    const z = point[2] + nz * distance;
    const hit = index.coveringAt(x, z).find((i) => ownerOfIndex[i].piece !== ownPiece);
    if (hit !== undefined) return { distance, height: index.heightOn(hit, x, z), owner: ownerOfIndex[hit] };
  }
  return null;
}

/** Two triangles spanning the strip between the edge (a, b) and the far surface. */
function skirtTriangles(a, b, aOut, bOut) {
  const triangles = [
    [a, b, bOut],
    [a, bOut, aOut],
  ];
  // Keep the skirt facing up, like the road it joins.
  return triangles.map((triangle) => {
    const [p, q, r] = triangle;
    const ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
    return ny < 0 ? [p, r, q] : triangle;
  });
}

/**
 * Fills the thin uncovered strips (2 cm to 0.5 m wide) between neighbouring drivable pieces
 * with skirt triangles, so a fast object cannot drop through a seam.
 * Each strip is filled once, from the piece with the lower index. Strips where the far side
 * is more than SEAM_MAX_RAMP away in height are reported as steps, not filled.
 *
 * Mutates `pieces`: adds triangles and groups to the piece that owns each skirt.
 * @param {{ triangles: number[][][][], groups: (string|null)[] }[]} pieces
 * @param {Set<string>} drivableGroups
 * @returns {{ filled: { count: number, length: number, at: number[][] }, steps: number[][], unresolved: number[][] }}
 */
export function bridgeSeams(pieces, drivableGroups) {
  const owners = [];
  pieces.forEach((piece, pieceIndex) => {
    piece.triangles.forEach((triangle, index) => {
      if (drivableGroups.has(piece.groups[index])) owners.push({ triangle, owner: { piece: pieceIndex, index } });
    });
  });
  const index = createPlanIndex(owners.map((entry) => entry.triangle));
  const ownerOfIndex = owners.map((entry) => entry.owner);
  const report = { filled: { count: 0, length: 0, at: [] }, steps: [], unresolved: [] };

  for (const edge of boundaryEdges(owners)) {
    const { a, b, triangle, owner } = edge;
    const [nx, nz] = outwardNormal(a, b, triangle);
    const near = measureStrip(index, ownerOfIndex, a, [nx, nz], owner.piece);
    const far = measureStrip(index, ownerOfIndex, b, [nx, nz], owner.piece);
    if (!near && !far) continue; // true outer edge of the road
    if (!near || !far) {
      // One end meets another piece and the other does not: a seam that ends mid-edge.
      report.unresolved.push([(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2]);
      continue;
    }
    if (near.distance < SEAM_MIN_GAP && far.distance < SEAM_MIN_GAP) continue;
    if (near.owner.piece <= owner.piece) continue; // filled from the other side, or never
    const otherSideLevel = Math.abs(near.height - a[1]) <= SEAM_MAX_RAMP && Math.abs(far.height - b[1]) <= SEAM_MAX_RAMP;
    if (!otherSideLevel) {
      report.steps.push([a[0], a[1], a[2]]);
      continue;
    }

    const aOut = [a[0] + nx * near.distance, near.height, a[2] + nz * near.distance];
    const bOut = [b[0] + nx * far.distance, far.height, b[2] + nz * far.distance];
    const piece = pieces[owner.piece];
    for (const skirt of skirtTriangles(a, b, aOut, bOut)) {
      piece.triangles.push(skirt);
      piece.groups.push(piece.groups[owner.index]);
    }
    report.filled.count++;
    report.filled.length += Math.hypot(b[0] - a[0], b[2] - a[2]);
    report.filled.at.push([(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2]);
  }
  return report;
}
