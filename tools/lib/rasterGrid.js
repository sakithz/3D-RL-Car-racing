/**
 * A top-down (X/Z) occupancy grid over the track, used for measuring.
 * Cell (column, row) covers world x = minX + column * cellSize, z = minZ + row * cellSize.
 */
export function createRasterGrid(bounds, cellSize) {
  const columns = Math.ceil((bounds.maxX - bounds.minX) / cellSize) + 3;
  const rows = Math.ceil((bounds.maxZ - bounds.minZ) / cellSize) + 3;
  return {
    columns,
    rows,
    cellSize,
    // One cell of padding on every side so thinning never touches the border.
    originX: bounds.minX - cellSize,
    originZ: bounds.minZ - cellSize,
    cells: new Uint8Array(columns * rows),
  };
}

export function worldToCell(grid, x, z) {
  return [(x - grid.originX) / grid.cellSize, (z - grid.originZ) / grid.cellSize];
}

export function cellToWorld(grid, column, row) {
  return [grid.originX + (column + 0.5) * grid.cellSize, grid.originZ + (row + 0.5) * grid.cellSize];
}

/** Bounding box in X/Z of a list of triangles. */
export function planBounds(triangles) {
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const triangle of triangles) {
    for (const [x, , z] of triangle) {
      bounds.minX = Math.min(bounds.minX, x);
      bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minZ = Math.min(bounds.minZ, z);
      bounds.maxZ = Math.max(bounds.maxZ, z);
    }
  }
  return bounds;
}

/** Marks every cell whose centre lies inside the triangle (seen from above). */
export function rasterizeTriangle(grid, triangle, value = 1) {
  const [a, b, c] = triangle.map(([x, , z]) => worldToCell(grid, x, z));
  const determinant = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  if (Math.abs(determinant) < 1e-9) return;

  const firstColumn = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const lastColumn = Math.min(grid.columns - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const firstRow = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const lastRow = Math.min(grid.rows - 1, Math.ceil(Math.max(a[1], b[1], c[1])));

  for (let row = firstRow; row <= lastRow; row++) {
    for (let column = firstColumn; column <= lastColumn; column++) {
      const px = column + 0.5;
      const pz = row + 0.5;
      const w1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[1])) / determinant;
      const w2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[1])) / determinant;
      if (w1 >= 0 && w2 >= 0 && 1 - w1 - w2 >= 0) grid.cells[row * grid.columns + column] = value;
    }
  }
}
