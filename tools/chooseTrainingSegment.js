/**
 * Lists the longest low-curvature stretches of the lap and the corner each one ends at, to choose the
 * training segment from (src/rl/trainingSegment.js).
 *
 *   npm run track:segments
 */
import { lapLength, loadCentreline } from '../src/track/centreline.js';
import { STRETCH_SEARCH, lowCurvatureStretches } from './lib/lowCurvatureStretches.js';

/** How far past the end of a stretch to look for the corner it ends at, m. */
const CORNER_REACH_M = 120;
/** A corner is tighter than this radius, m. */
const CORNER_RADIUS_M = 100;
const LISTED = 5;

const centreline = loadCentreline();
const spacing = lapLength / centreline.samples.length;
console.log(`stretches with radius above ${(1 / STRETCH_SEARCH.maxCurvaturePerM).toFixed(0)} m, smoothed over ${STRETCH_SEARCH.smoothingM} m, at least ${STRETCH_SEARCH.minLengthM} m:`);
for (const stretch of lowCurvatureStretches(centreline).slice(0, LISTED)) {
  const from = Math.round(stretch.toS / spacing);
  const ahead = centreline.samples.slice(from, from + Math.round(CORNER_REACH_M / spacing));
  const tightest = ahead.reduce((best, sample) => (Math.abs(sample.curvature) > Math.abs(best.curvature) ? sample : best), ahead[0]);
  const radius = 1 / Math.abs(tightest.curvature);
  const corner = radius < CORNER_RADIUS_M ? `a ${tightest.curvature > 0 ? 'left' : 'right'} corner of radius ${radius.toFixed(0)} m at s ${tightest.s.toFixed(0)}` : 'no tight corner within ' + CORNER_REACH_M + ' m';
  console.log(`  s ${stretch.fromS.toFixed(0)} to ${stretch.toS.toFixed(0)}  (${stretch.lengthM.toFixed(0)} m), ends at ${corner}`);
}
