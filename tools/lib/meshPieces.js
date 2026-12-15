/** Two vertices closer than this (source units) count as the same point. */
const WELD_TOLERANCE = 0.05;

const pointKey = ([x, y, z]) =>
  `${Math.round(x / WELD_TOLERANCE)},${Math.round(y / WELD_TOLERANCE)},${Math.round(z / WELD_TOLERANCE)}`;

/**
 * Groups triangles into connected pieces: triangles that share a vertex
 * belong to the same piece.
 * @param {number[][][]} triangles
 * @returns {number[]} piece id for each triangle
 */
export function findPieces(triangles) {
  const parent = [];
  const idOfPoint = new Map();
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const idFor = (key) => {
    if (!idOfPoint.has(key)) {
      idOfPoint.set(key, parent.length);
      parent.push(parent.length);
    }
    return idOfPoint.get(key);
  };

  const corners = triangles.map((triangle) => triangle.map((point) => idFor(pointKey(point))));
  for (const [a, b, c] of corners) {
    parent[find(a)] = find(b);
    parent[find(b)] = find(c);
  }
  return corners.map(([a]) => find(a));
}

/** Id of the piece whose triangle centre is nearest to the seed point (X/Z). */
export function pieceNearest(triangles, pieceIds, [seedX, seedZ]) {
  let nearest = -1;
  let nearestDistance = Infinity;
  triangles.forEach((triangle, index) => {
    const [cx, cz] = triangleCentre(triangle);
    const distance = (cx - seedX) ** 2 + (cz - seedZ) ** 2;
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = pieceIds[index];
    }
  });
  return nearest;
}

/** Centre of a triangle seen from above: [x, z]. */
export function triangleCentre(triangle) {
  return [
    (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3,
    (triangle[0][2] + triangle[1][2] + triangle[2][2]) / 3,
  ];
}
