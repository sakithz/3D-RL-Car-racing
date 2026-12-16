/**
 * Measurements of one candidate route through a stretch of the lap. Pure: samples and geometry
 * in, numbers out, so each piece can be tested on its own.
 */
import { createRoadSpans } from './roadSpans.js';

const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

/** Index of the sample nearest to [x, z]. */
export function nearestIndex(samples, [x, z]) {
  let best = 0;
  let bestSquared = Infinity;
  samples.forEach((p, i) => {
    const squared = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (squared < bestSquared) {
      bestSquared = squared;
      best = i;
    }
  });
  return best;
}

/** The samples from the one nearest `from` to the one nearest `to`, going forward round the lap. */
export function stretchBetween(samples, from, to) {
  const start = nearestIndex(samples, from);
  const end = nearestIndex(samples, to);
  const count = (end - start + samples.length) % samples.length;
  return Array.from({ length: count + 1 }, (_, k) => samples[(start + k) % samples.length]);
}

/** Length along the samples, metres. */
export function lengthOf(stretch) {
  return stretch.slice(1).reduce((sum, p, i) => sum + distance(stretch[i], p), 0);
}

/** Road width (both half-widths) at every `everyM` metres along the stretch. */
export function widthProfile(stretch, everyM) {
  const rows = [];
  let along = 0;
  let next = 0;
  stretch.forEach((p, i) => {
    if (i > 0) along += distance(stretch[i - 1], p);
    if (along >= next) {
      rows.push({ atM: along, widthM: p.leftHalfWidth + p.rightHalfWidth });
      next += everyM;
    }
  });
  return rows;
}

/** Smallest, median and largest road width over the stretch. */
export function widthSummary(stretch) {
  const widths = stretch.map((p) => p.leftHalfWidth + p.rightHalfWidth).sort((a, b) => a - b);
  return { min: widths[0], median: widths[Math.floor(widths.length / 2)], max: widths.at(-1) };
}

/**
 * How much of the stretch has each off-road surface within `reachM` metres beyond either road edge,
 * per side. `surfaces` maps a surface name to its triangles. Returns metres per surface and side.
 */
export function sideSurfaces(stretch, surfaces, { reachM, stepM, spans }) {
  const coverage = Object.fromEntries(Object.keys(surfaces).map((name) => [name, { left: 0, right: 0 }]));
  const probe = (p, heading, side, lateralM) => {
    const sign = side === 'left' ? 1 : -1;
    return [p.x + sign * lateralM * Math.cos(heading), p.z - sign * lateralM * Math.sin(heading)];
  };
  stretch.forEach((p, i) => {
    const next = stretch[Math.min(i + 1, stretch.length - 1)];
    const step = stretch.length > 1 ? distance(p, next) : 0;
    for (const side of ['left', 'right']) {
      const edge = side === 'left' ? p.leftHalfWidth : p.rightHalfWidth;
      const seen = new Set();
      for (let lateral = stepM; lateral <= reachM; lateral += stepM) {
        const [x, z] = probe(p, p.headingRad, side, edge + lateral);
        for (const name of Object.keys(surfaces)) {
          if (!seen.has(name) && spans[name].heightAt(x, z) !== null) seen.add(name);
        }
      }
      for (const name of seen) coverage[name][side] += step;
    }
  });
  return coverage;
}

/** Length of the stretch farther than `thresholdM` from every sample of the other stretch. */
export function unsharedLength(stretch, other, thresholdM) {
  const far = stretch.filter((p) => Math.sqrt(Math.min(...other.map((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2))) > thresholdM);
  return far.length * (lengthOf(stretch) / Math.max(1, stretch.length - 1));
}

/** Spans (cross-section queries) for each off-road surface, built with the centreline's own settings. */
export function surfaceSpans(surfaces, spansConfig) {
  return Object.fromEntries(Object.entries(surfaces).map(([name, triangles]) => [name, createRoadSpans(triangles, spansConfig)]));
}
