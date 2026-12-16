/**
 * Route choices: for each place in ROUTE_PLACES, builds the lap with each option, draws every
 * candidate through the place as a coloured line over the road, and prints what each one covers.
 * It does not change CENTRELINE_BUILD.routeChoices: that is picked by hand.
 *
 *   npm run track:routes
 */
import sharp from 'sharp';
import { TRACK } from '../src/config.js';
import { buildCentreline } from './lib/buildCentreline.js';
import { CENTRELINE_BUILD } from './lib/centrelineConfig.js';
import { loadOffroadSurfaces } from './lib/loadOffroadSurfaces.js';
import { loadRoadGeometry } from './lib/loadRoadGeometry.js';
import { LAP_WAYPOINTS, ROUTE_PLACES } from './lib/lapWaypoints.js';
import { resolveProjectPath } from './lib/projectPaths.js';
import { guideWaypoints } from './lib/routeChoices.js';
import { lengthOf, sideSurfaces, stretchBetween, surfaceSpans, unsharedLength, widthProfile, widthSummary } from './lib/routeReport.js';
import { plotZoom } from './lib/zoomPlot.js';

const REPORT = Object.freeze({
  viewHalfSizeM: 160,
  widthEveryM: 20,
  /** How far beyond each road edge kerb, grass and gravel are looked for. */
  surfaceReachM: 6,
  surfaceStepM: 0.5,
  /** A path within this distance of the other option is shared with it, not bypass road. */
  sharedWithinM: 6,
  /** One colour per option, in the order the options are listed in ROUTE_PLACES. */
  palette: Object.freeze(['#d7263d', '#0b3d91', '#2a9d8f']),
});

const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const metresOf = (point) => point.map((value) => value * TRACK.metresPerSourceUnit);
const describeSurfaces = (coverage) => Object.entries(coverage)
  .filter(([, sides]) => sides.left + sides.right > 0)
  .map(([name, sides]) => `${name} left ${sides.left.toFixed(0)} m, right ${sides.right.toFixed(0)} m`)
  .join('; ') || 'none';

const { road, barriers } = await loadRoadGeometry(CENTRELINE_BUILD);
const surfaces = await loadOffroadSurfaces();
const spans = surfaceSpans(surfaces, CENTRELINE_BUILD.spans);
const start = TRACK.startLine.source.map((value) => value * TRACK.metresPerSourceUnit);

const build = (choices) => buildCentreline({
  triangles: road,
  barriers,
  guide: guideWaypoints(LAP_WAYPOINTS, ROUTE_PLACES, choices).map(metresOf),
  start,
  config: CENTRELINE_BUILD,
});

for (const [name, place] of Object.entries(ROUTE_PLACES)) {
  const current = CENTRELINE_BUILD.routeChoices[name];
  const from = metresOf(LAP_WAYPOINTS[place.from]);
  const to = metresOf(LAP_WAYPOINTS[place.to]);
  const options = Object.keys(place.options);

  const candidates = options.map((option, i) => {
    const lap = build({ ...CENTRELINE_BUILD.routeChoices, [name]: option });
    const stretch = stretchBetween(lap.samples, from, to);
    return {
      option,
      label: option + (option === current ? ' (current)' : ''),
      colour: REPORT.palette[i],
      lapLength: lap.lapLength,
      stretch,
    };
  });

  const points = [from, to, ...options.flatMap((option) => place.options[option].map(metresOf))];
  const centre = [0, 1].map((axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length);
  const svg = plotZoom({
    title: `${name}: between waypoints ${place.from} and ${place.to}. One coloured line per option; kerb orange, grass green, gravel sand.`,
    centre,
    halfSizeM: REPORT.viewHalfSizeM,
    road,
    surfaces,
    paths: candidates.map(({ label, colour, stretch }) => ({ label, colour, samples: stretch })),
  });
  const pngPath = resolveProjectPath(`docs/route-${kebab(name)}.png`);
  await sharp(Buffer.from(svg)).png().toFile(pngPath);

  console.log(`\n${name}  (picture: ${pngPath})`);
  for (const candidate of candidates) {
    const others = candidates.filter((c) => c !== candidate).flatMap((c) => c.stretch);
    const { min, median, max } = widthSummary(candidate.stretch);
    const profile = widthProfile(candidate.stretch, REPORT.widthEveryM).map((row) => `${row.atM.toFixed(0)}:${row.widthM.toFixed(1)}`).join('  ');
    const coverage = sideSurfaces(candidate.stretch, surfaces, { reachM: REPORT.surfaceReachM, stepM: REPORT.surfaceStepM, spans });
    const unshared = candidates.length > 1 ? unsharedLength(candidate.stretch, others, REPORT.sharedWithinM) : 0;
    console.log(`  ${candidate.label}`);
    console.log(`    lap ${candidate.lapLength.toFixed(1)} m, this stretch ${lengthOf(candidate.stretch).toFixed(1)} m`);
    console.log(`    road width min/median/max ${min.toFixed(2)} / ${median.toFixed(2)} / ${max.toFixed(2)} m`);
    console.log(`    width every ${REPORT.widthEveryM} m (m:width) ${profile}`);
    console.log(`    off-road within ${REPORT.surfaceReachM} m of the edge: ${describeSurfaces(coverage)}`);
    console.log(`    not shared with the other option (bypass road): ${unshared.toFixed(1)} m`);
  }
  if (candidates.length === 2) {
    const [a, b] = candidates;
    console.log(`  lap length change, ${b.label} minus ${a.label}: ${(b.lapLength - a.lapLength).toFixed(1)} m`);
  }
}
