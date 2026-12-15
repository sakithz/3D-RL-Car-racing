const FAR = 1e20;

/** Exact 1D squared distance transform (Felzenszwalb and Huttenlocher). */
function transformLine(input, output, length, hull, boundaries) {
  let last = 0;
  hull[0] = 0;
  boundaries[0] = -FAR;
  boundaries[1] = FAR;
  for (let q = 1; q < length; q++) {
    let intersection;
    for (;;) {
      const p = hull[last];
      intersection = (input[q] + q * q - (input[p] + p * p)) / (2 * q - 2 * p);
      if (intersection > boundaries[last]) break;
      last--;
    }
    last++;
    hull[last] = q;
    boundaries[last] = intersection;
    boundaries[last + 1] = FAR;
  }
  last = 0;
  for (let q = 0; q < length; q++) {
    while (boundaries[last + 1] < q) last++;
    const p = hull[last];
    output[q] = (q - p) * (q - p) + input[p];
  }
}

/**
 * Distance, in cells, from every cell to the nearest empty (0) cell.
 * Cells inside a road therefore hold the distance to the road edge.
 * @returns {Float32Array}
 */
export function distanceToEmpty(cells, columns, rows) {
  const squared = new Float32Array(columns * rows);
  for (let i = 0; i < squared.length; i++) squared[i] = cells[i] ? FAR : 0;

  const longest = Math.max(columns, rows);
  const input = new Float32Array(longest);
  const output = new Float32Array(longest);
  const hull = new Int32Array(longest);
  const boundaries = new Float32Array(longest + 1);

  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) input[row] = squared[row * columns + column];
    transformLine(input, output, rows, hull, boundaries);
    for (let row = 0; row < rows; row++) squared[row * columns + column] = output[row];
  }
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) input[column] = squared[row * columns + column];
    transformLine(input, output, columns, hull, boundaries);
    for (let column = 0; column < columns; column++) squared[row * columns + column] = output[column];
  }
  for (let i = 0; i < squared.length; i++) squared[i] = Math.sqrt(squared[i]);
  return squared;
}
