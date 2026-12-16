/**
 * Builds a closed, evenly sampled lap centreline from road triangles.
 *
 *   1. rough route: cheapest path through a raster of the road, via the guide waypoints
 *   2. centring: cast across the road at each sample and move to the middle
 *   3. smoothing: moving average, rejected wherever it would get too close to an edge
 *   4. framing: rotate so s = 0 is abeam the start point, then measure
 *
 * Coordinates are metres, +Y up. Heading is yaw about +Y with 0 facing +Z; "left" of a heading h
 * is (cos h, -sin h) in X/Z. Curvature is d(heading)/ds, so left turns are positive.
 */
import { distanceToEmpty } from './distanceTransform.js';
import { cellToWorld, createRasterGrid, planBounds, rasterizeTriangle, worldToCell } from './rasterGrid.js';
import { routeAlongCentre, snapToNearestRoad } from './centreRoute.js';
import { createRoadSpans } from './roadSpans.js';

const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const at = (points, i) => points[((i % points.length) + points.length) % points.length];

/** Clears the raster cells a barrier passes through, so no route can cross it. */
function blockBarriers(grid, barriers) {
  for (const [a, b] of barriers) {
    const [ac, ar] = worldToCell(grid, ...a);
    const [bc, br] = worldToCell(grid, ...b);
    const steps = Math.ceil(Math.max(Math.abs(bc - ac), Math.abs(br - ar)) * 2) + 1;
    for (let k = 0; k <= steps; k++) {
      const column = Math.floor(ac + ((bc - ac) * k) / steps);
      const row = Math.floor(ar + ((br - ar) * k) / steps);
      // A 2 x 2 brush, so an 8-connected route cannot slip diagonally through the line.
      for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const c = column + dc;
        const r = row + dr;
        if (c >= 0 && r >= 0 && c < grid.columns && r < grid.rows) grid.cells[r * grid.columns + c] = 0;
      }
    }
  }
}

function roughRoute(triangles, barriers, allWaypoints, { cellSizeM, waypointSnapM, centringReferenceM, skipWaypoints }) {
  const guide = allWaypoints.filter((_, i) => !skipWaypoints.includes(i));
  const grid = createRasterGrid(planBounds(triangles), cellSizeM);
  for (const triangle of triangles) rasterizeTriangle(grid, triangle);
  blockBarriers(grid, barriers);
  const edgeDistance = distanceToEmpty(grid.cells, grid.columns, grid.rows);
  const stops = guide.map(([x, z], i) => {
    const cell = snapToNearestRoad(grid, ...worldToCell(grid, x, z), Math.ceil(waypointSnapM / cellSizeM));
    if (cell === -1) throw new Error(`Waypoint ${i} is not within ${waypointSnapM} m of the road`);
    return cell;
  });
  return stops.flatMap((from, i) => {
    const leg = routeAlongCentre(grid, edgeDistance, from, at(stops, i + 1), centringReferenceM / cellSizeM);
    if (!leg) throw new Error(`No road route from waypoint ${i} to ${(i + 1) % stops.length}`);
    return leg.slice(0, -1).map((cell) => {
      const column = cell % grid.columns;
      return cellToWorld(grid, column, (cell - column) / grid.columns);
    });
  });
}

/** Resamples a closed [x, z] polyline at equal steps no longer than `spacingM`. */
function resample(points, spacingM) {
  const lengths = points.map((p, i) => Math.hypot(at(points, i + 1)[0] - p[0], at(points, i + 1)[1] - p[1]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const count = Math.ceil(total / spacingM);
  const out = [];
  let segment = 0;
  let before = 0;
  for (let i = 0; i < count; i++) {
    const target = (i * total) / count;
    while (segment < points.length - 1 && before + lengths[segment] < target) before += lengths[segment++];
    const t = lengths[segment] ? (target - before) / lengths[segment] : 0;
    const [ax, az] = points[segment];
    const [bx, bz] = at(points, segment + 1);
    out.push([ax + t * (bx - ax), az + t * (bz - az)]);
  }
  return out;
}

const samplesIn = (metres, spacingM) => Math.max(1, Math.round(metres / spacingM));

function headingAt(points, i, reach) {
  const [ax, az] = at(points, i - reach);
  const [bx, bz] = at(points, i + reach);
  return Math.atan2(bx - ax, bz - az);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function centre(points, spans, config) {
  const spacing = config.sampleSpacingM;
  const reach = samplesIn(config.centring.tangentWindowM / 2, spacing);
  const half = samplesIn(config.centring.medianWindowM / 2, spacing);
  let current = points;
  for (let pass = 0; pass < config.centring.passes; pass++) {
    const headings = current.map((_, i) => headingAt(current, i, reach));
    const across = current.map(([x, z], i) => spans.spanAt(x, z, Math.cos(headings[i]), -Math.sin(headings[i])));
    const raw = across.map((span) => (span ? (span.forward - span.backward) / 2 : 0));
    const widths = across.map((span) => (span ? span.forward + span.backward : 0));
    const moved = current.map(([x, z], i) => {
      if (widths[i] > config.centring.openPadAboveM) return [x, z];
      const window = (values) => Array.from({ length: 2 * half + 1 }, (_, k) => at(values, i + k - half));
      const sideRoad = widths[i] > median(window(widths)) + config.centring.sideRoadWideningM;
      const shift = sideRoad ? median(window(raw)) : raw[i];
      const candidate = [x + shift * Math.cos(headings[i]), z - shift * Math.sin(headings[i])];
      return spans.heightAt(...candidate) === null ? [x, z] : candidate;
    });
    current = resample(moved, spacing);
  }
  return current;
}

function clearance(point, heading, spans) {
  if (spans.heightAt(...point) === null) return -Infinity;
  const span = spans.spanAt(...point, Math.cos(heading), -Math.sin(heading));
  return span ? Math.min(span.forward, span.backward) : -Infinity;
}

/** Runs of consecutive indices (cyclic) for which `flags` is true, as [first, length]. */
function cyclicRuns(flags) {
  const origin = flags.indexOf(false);
  if (origin === -1) return [];
  const runs = [];
  for (let k = 1; k <= flags.length; k++) {
    const i = (origin + k) % flags.length;
    if (!flags[i]) continue;
    const last = runs.at(-1);
    if (last && (last[0] + last[1]) % flags.length === i) last[1]++;
    else runs.push([i, 1]);
  }
  return runs;
}

/** Cubic Hermite curve from points[from] to points[to], leaving and arriving along the existing line. */
function hermite(points, from, count) {
  const to = from + count;
  const p = at(points, from);
  const q = at(points, to);
  const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const tangent = (i) => {
    const h = headingAt(points, i, 2);
    return [Math.sin(h) * chord, Math.cos(h) * chord];
  };
  const m = tangent(from - 2);
  const n = tangent(to + 2);
  return Array.from({ length: count + 1 }, (_, k) => {
    const t = k / count;
    const basis = [2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, -2 * t ** 3 + 3 * t ** 2, t ** 3 - t ** 2];
    return [0, 1].map((axis) => basis[0] * p[axis] + basis[1] * m[axis] + basis[2] * q[axis] + basis[3] * n[axis]);
  });
}

function bridgeJunctions(points, spans, config) {
  const { junctionAboveM, maxRunM, padM, minEdgeClearanceM } = config.bridging;
  const spacing = config.sampleSpacingM;
  const pad = samplesIn(padM, spacing);
  const wide = points.map(([x, z], i) => {
    const h = headingAt(points, i, 2);
    const span = spans.spanAt(x, z, Math.cos(h), -Math.sin(h));
    return Boolean(span) && span.forward + span.backward > junctionAboveM;
  });
  const padded = wide.map((_, i) => Array.from({ length: 2 * pad + 1 }, (_, k) => at(wide, i + k - pad)).some(Boolean));
  const out = points.map((point) => point);
  for (const [first, length] of cyclicRuns(padded)) {
    if ((length - 2 * pad) * spacing > maxRunM) continue;
    const curve = hermite(points, first - 1, length + 1);
    const fits = curve.every((point, k) => clearance(point, headingAt(points, first - 1 + k, 2), spans) >= minEdgeClearanceM);
    if (fits) curve.forEach((point, k) => { out[(first - 1 + k + points.length) % points.length] = point; });
  }
  return resample(out, spacing);
}

function smooth(points, spans, config) {
  const { windowM, passes, minEdgeClearanceM } = config.smoothing;
  const half = samplesIn(windowM / 2, config.sampleSpacingM);
  let current = points;
  for (let pass = 0; pass < passes; pass++) {
    current = current.map((point, i) => {
      let x = 0;
      let z = 0;
      for (let k = -half; k <= half; k++) {
        x += at(current, i + k)[0];
        z += at(current, i + k)[1];
      }
      const candidate = [x / (2 * half + 1), z / (2 * half + 1)];
      const heading = headingAt(current, i, 1);
      const allowed = Math.min(minEdgeClearanceM, clearance(point, heading, spans));
      return clearance(candidate, heading, spans) >= allowed ? candidate : point;
    });
  }
  return current;
}

/** Smooths only around corners tighter than the minimum radius, never closer to an edge than allowed. */
function relaxTightCorners(points, spans, config) {
  const { minRadiusM, reachM, maxPasses } = config.relaxing;
  const spacing = config.sampleSpacingM;
  const reach = samplesIn(config.derivativeHalfWindowM.curvature, spacing);
  const spread = samplesIn(reachM, spacing);
  let current = points;
  for (let pass = 0; pass < maxPasses; pass++) {
    const headings = current.map((_, i) => headingAt(current, i, 1));
    const tight = current.map((_, i) =>
      Math.abs(wrapAngle(at(headings, i + reach) - at(headings, i - reach))) / (2 * reach * spacing) > 1 / minRadiusM);
    if (!tight.includes(true)) break;
    current = resample(current.map((point, i) => {
      const near = Array.from({ length: 2 * spread + 1 }, (_, k) => at(tight, i + k - spread)).some(Boolean);
      if (!near) return point;
      const [a, b] = [at(current, i - 1), at(current, i + 1)];
      const candidate = [(a[0] + 2 * point[0] + b[0]) / 4, (a[1] + 2 * point[1] + b[1]) / 4];
      const allowed = Math.min(config.smoothing.minEdgeClearanceM, clearance(point, headings[i], spans));
      return clearance(candidate, headings[i], spans) >= allowed ? candidate : point;
    }), spacing);
  }
  return current;
}

/** The nearest point to `point` that has asphalt under it, or `point` itself if none is in reach. */
function ontoAsphalt(point, spans, { maxM, stepM, directions }) {
  if (spans.heightAt(...point) !== null) return point;
  for (let radius = stepM; radius <= maxM; radius += stepM) {
    for (let k = 0; k < directions; k++) {
      const angle = (k * 2 * Math.PI) / directions;
      const candidate = [point[0] + radius * Math.sin(angle), point[1] + radius * Math.cos(angle)];
      if (spans.heightAt(...candidate) !== null) return candidate;
    }
  }
  return point;
}

/** Re-parameterises a closed polyline so its first sample is the point abeam `start`. */
function startAt(points, [x, z], spacingM) {
  let best = { squared: Infinity };
  points.forEach(([ax, az], i) => {
    const [bx, bz] = at(points, i + 1);
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const foot = [ax + t * dx, az + t * dz];
    const squared = (foot[0] - x) ** 2 + (foot[1] - z) ** 2;
    if (squared < best.squared) best = { squared, index: i, foot };
  });
  const rotated = [best.foot, ...points.slice(best.index + 1), ...points.slice(0, best.index + 1)];
  return resample(rotated, spacingM);
}

/**
 * @param {object} input
 * @param {number[][][]} input.triangles road triangles only, in metres
 * @param {number[][][]} [input.barriers] plan segments the centreline must not cross
 * @param {number[][]} input.guide rough [x, z] waypoints in travel order, in metres
 * @param {number[]} input.start [x, z] of the start line, in metres
 * @param {typeof import('./centrelineConfig.js').CENTRELINE_BUILD} input.config
 * @returns {{ lapLength: number, samples: object[] }}
 */
export function buildCentreline({ triangles, barriers = [], guide, start, config }) {
  const spans = createRoadSpans(triangles, config.spans, barriers);
  const rough = resample(roughRoute(triangles, barriers, guide, config.route), config.sampleSpacingM);
  const smoothed = smooth(bridgeJunctions(centre(rough, spans, config), spans, config), spans, config);
  const points = startAt(relaxTightCorners(smoothed, spans, config), start, config.sampleSpacingM)
    .map((point) => ontoAsphalt(point, spans, config.seamEscape));

  const lapLength = points.reduce((sum, p, i) => sum + Math.hypot(at(points, i + 1)[0] - p[0], at(points, i + 1)[1] - p[1]), 0);
  const step = lapLength / points.length;
  const headingReach = samplesIn(config.derivativeHalfWindowM.heading, step);
  const curvatureReach = samplesIn(config.derivativeHalfWindowM.curvature, step);
  const headings = points.map((_, i) => headingAt(points, i, headingReach));

  const samples = points.map(([x, z], i) => {
    const heading = headings[i];
    const span = spans.spanAt(x, z, Math.cos(heading), -Math.sin(heading));
    const y = spans.heightAt(x, z);
    if (!span || y === null) throw new Error(`Centreline sample ${i} at ${x.toFixed(1)}, ${z.toFixed(1)} is off the road`);
    return {
      s: i * step,
      x,
      y,
      z,
      headingRad: heading,
      leftHalfWidth: span.forward,
      rightHalfWidth: span.backward,
      curvature: wrapAngle(at(headings, i + curvatureReach) - at(headings, i - curvatureReach)) / (2 * curvatureReach * step),
    };
  });
  return { lapLength, samples };
}
