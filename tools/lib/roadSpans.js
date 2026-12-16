/**
 * Exact top-down cross-sections of a triangulated road surface.
 *
 * A line is clipped against every triangle in the grid cells it crosses, and the clipped
 * intervals are merged. Nothing is rasterised, so edge positions are exact. Barriers (plan line
 * segments, such as a guardrail standing on the asphalt) also end a cross-section.
 */

/** Plan determinant (m²) below which a triangle is treated as degenerate. */
const MIN_PLAN_DETERMINANT_M2 = 1e-12;
/** Slack (barycentric, unitless) for counting a point on a triangle's edge as inside. */
const INSIDE_TOLERANCE = 1e-9;

/** Buckets items by the grid cells their plan bounding box touches. */
function createGrid(items, cellSizeM, planPointsOf) {
  const cells = new Map();
  const cellOf = (value) => Math.floor(value / cellSizeM);
  items.forEach((item, index) => {
    const xs = planPointsOf(item).map((p) => p[0]);
    const zs = planPointsOf(item).map((p) => p[1]);
    for (let cx = cellOf(Math.min(...xs)); cx <= cellOf(Math.max(...xs)); cx++) {
      for (let cz = cellOf(Math.min(...zs)); cz <= cellOf(Math.max(...zs)); cz++) {
        const key = `${cx},${cz}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(index);
      }
    }
  });
  return {
    inBox(x0, z0, x1, z1) {
      const found = new Set();
      for (let cx = cellOf(Math.min(x0, x1)); cx <= cellOf(Math.max(x0, x1)); cx++) {
        for (let cz = cellOf(Math.min(z0, z1)); cz <= cellOf(Math.max(z0, z1)); cz++) {
          for (const index of cells.get(`${cx},${cz}`) ?? []) found.add(index);
        }
      }
      return found;
    },
  };
}

/** Parameter t where the line (x + t dx, z + t dz) crosses the segment a-b, or null. */
function crossing([a, b], x, z, dx, dz) {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const det = dx * ez - dz * ex;
  if (det === 0) return null;
  const u = ((a[0] - x) * dz - (a[1] - z) * dx) / det;
  if (u < 0 || u > 1) return null;
  return ((a[0] - x) * ez - (a[1] - z) * ex) / det;
}

/** Parameter range [t0, t1] where (x + t dx, z + t dz) lies inside the triangle, or null. */
function clip(triangle, x, z, dx, dz, reach) {
  const [a, b, c] = triangle;
  const orientation = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
  if (Math.abs(orientation) < MIN_PLAN_DETERMINANT_M2) return null;
  const sign = Math.sign(orientation);
  let t0 = -reach;
  let t1 = reach;
  for (let i = 0; i < 3; i++) {
    const p = triangle[i];
    const q = triangle[(i + 1) % 3];
    const ex = q[0] - p[0];
    const ez = q[2] - p[2];
    const base = sign * (ex * (z - p[2]) - ez * (x - p[0]));
    const rate = sign * (ex * dz - ez * dx);
    if (rate === 0) {
      if (base < 0) return null;
    } else if (rate > 0) t0 = Math.max(t0, -base / rate);
    else t1 = Math.min(t1, -base / rate);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/**
 * @param {number[][][]} triangles each triangle is three [x, y, z] points, in metres
 * @param {{ cellSizeM: number, seamToleranceM: number, maxReachM: number }} options
 *   seamToleranceM: gaps up to this wide between triangles still count as road
 *   maxReachM: how far either way a cross-section looks for an edge
 * @param {number[][][]} [barriers] plan segments, each [[x, z], [x, z]], that also end a span
 */
export function createRoadSpans(triangles, { cellSizeM, seamToleranceM, maxReachM }, barriers = []) {
  const grid = createGrid(triangles, cellSizeM, (triangle) => triangle.map((p) => [p[0], p[2]]));
  const barrierGrid = createGrid(barriers, cellSizeM, (segment) => segment);

  return {
    /**
     * Unbroken road through (x, z) along the unit direction (dx, dz).
     * @returns {{ forward: number, backward: number } | null} metres to each edge, or null off the road
     */
    spanAt(x, z, dx, dz) {
      const intervals = [];
      const candidates = grid.inBox(x - dx * maxReachM, z - dz * maxReachM, x + dx * maxReachM, z + dz * maxReachM);
      for (const index of candidates) {
        const interval = clip(triangles[index], x, z, dx, dz, maxReachM);
        if (interval) intervals.push(interval);
      }
      intervals.sort((p, q) => p[0] - q[0]);
      let current = null;
      for (const [start, end] of intervals) {
        if (current && start <= current[1] + seamToleranceM) current[1] = Math.max(current[1], end);
        else {
          if (current && current[0] <= seamToleranceM && current[1] >= -seamToleranceM) break;
          current = [start, end];
        }
      }
      if (!current || current[0] > seamToleranceM || current[1] < -seamToleranceM) return null;
      let forward = Math.max(0, current[1]);
      let backward = Math.max(0, -current[0]);
      for (const index of barrierGrid.inBox(x - dx * backward, z - dz * backward, x + dx * forward, z + dz * forward)) {
        const t = crossing(barriers[index], x, z, dx, dz);
        if (t === null) continue;
        if (t >= 0) forward = Math.min(forward, t);
        else backward = Math.min(backward, -t);
      }
      return { forward, backward };
    },

    /** Height (m) of the highest road surface above (x, z), or null off the road. */
    heightAt(x, z) {
      let best = null;
      for (const index of grid.inBox(x, z, x, z)) {
        const [a, b, c] = triangles[index];
        const det = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
        if (Math.abs(det) < MIN_PLAN_DETERMINANT_M2) continue;
        const w1 = ((b[0] - x) * (c[2] - z) - (c[0] - x) * (b[2] - z)) / det;
        const w2 = ((c[0] - x) * (a[2] - z) - (a[0] - x) * (c[2] - z)) / det;
        const w3 = 1 - w1 - w2;
        if (Math.min(w1, w2, w3) < -INSIDE_TOLERANCE) continue;
        const y = w1 * a[1] + w2 * b[1] + w3 * c[1];
        if (best === null || y > best) best = y;
      }
      return best;
    },
  };
}
