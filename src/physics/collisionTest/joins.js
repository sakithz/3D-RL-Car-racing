import { FAST_TEST } from './testSettings.js';

/** Corners closer than this (metres) are treated as the same point when matching seams. */
const WELD_TOLERANCE = 0.01;
/** Spacing of the checks that a run stays over the road. */
const COVERAGE_STEP = 1;

const round = (value) => Math.round(value / WELD_TOLERANCE);
const cornerKey = (p) => `${round(p[0])},${round(p[1])},${round(p[2])}`;

/**
 * Seams where two different source road meshes share an edge.
 * Fired across such a seam, an object meets the join between two road pieces.
 *
 * @param {{ a: number[], b: number[], c: number[], node: string }[]} triangles
 * @returns {{ x: number, y: number, z: number, length: number, edge: number[][] }[]}
 */
export function findSeams(triangles) {
  const edges = new Map();
  for (const triangle of triangles) {
    const corners = [triangle.a, triangle.b, triangle.c];
    for (let i = 0; i < 3; i++) {
      const from = corners[i];
      const to = corners[(i + 1) % 3];
      const [first, second] = cornerKey(from) < cornerKey(to) ? [from, to] : [to, from];
      const key = `${cornerKey(first)}|${cornerKey(second)}`;
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push({ node: triangle.node, from: first, to: second });
    }
  }

  const seams = [];
  for (const sharers of edges.values()) {
    if (new Set(sharers.map(({ node }) => node)).size < 2) continue;
    const { from, to } = sharers[0];
    seams.push({
      x: (from[0] + to[0]) / 2,
      y: (from[1] + to[1]) / 2,
      z: (from[2] + to[2]) / 2,
      length: Math.hypot(to[0] - from[0], to[2] - from[2]),
      edge: [from, to],
    });
  }
  return seams;
}

/** True when every point of the run, sampled along its length, is over a road triangle. */
function runStaysOnRoad(surface, seam, direction) {
  const total = FAST_TEST.runUp + FAST_TEST.runOut;
  for (let travelled = 0; travelled <= total; travelled += COVERAGE_STEP) {
    const along = travelled - FAST_TEST.runUp;
    if (!surface.surfaceAt(seam.x + direction[0] * along, seam.z + direction[1] * along)) return false;
  }
  return true;
}

/**
 * Picks seams to fire an object across: road-wide seams where a straight run
 * across them stays on the road, spread around the lap.
 *
 * @returns {{ x: number, y: number, z: number, length: number, direction: number[] }[]}
 */
export function selectJoins(triangles, surface) {
  const candidates = [];
  for (const seam of findSeams(triangles)) {
    if (seam.length < FAST_TEST.minJoinLength) continue;
    const [from, to] = seam.edge;
    const normal = [-(to[2] - from[2]) / seam.length, (to[0] - from[0]) / seam.length];
    const direction = [normal, normal.map((value) => -value)].find((option) => runStaysOnRoad(surface, seam, option));
    if (direction) candidates.push({ ...seam, direction });
  }

  // Farthest-point sampling spreads the chosen joins over the whole lap.
  const chosen = [];
  while (chosen.length < Math.min(FAST_TEST.joinCount, candidates.length)) {
    const distanceToChosen = (join) => Math.min(...chosen.map((other) => Math.hypot(join.x - other.x, join.z - other.z)));
    const next = chosen.length === 0
      ? candidates[0]
      : candidates.reduce((best, join) => (distanceToChosen(join) > distanceToChosen(best) ? join : best));
    chosen.push(next);
  }
  return chosen.map(({ edge, ...join }) => join);
}
