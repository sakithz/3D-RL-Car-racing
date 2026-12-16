/**
 * Rebuilds assets/processed/centreline.json from the road triangles of the collision file.
 *
 *   npm run track:centreline
 *   npm run track:centreline -- <out.json> <out.png>
 */
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { ASSET_PATHS, TRACK } from '../src/config.js';
import { buildCentreline } from './lib/buildCentreline.js';
import { CENTRELINE_BUILD } from './lib/centrelineConfig.js';
import { plotCentreline } from './lib/centrelinePlot.js';
import { describeCentreline } from './lib/centrelineReport.js';
import { LAP_WAYPOINTS, ROUTE_PLACES } from './lib/lapWaypoints.js';
import { guideWaypoints } from './lib/routeChoices.js';
import { createRoadSpans } from './lib/roadSpans.js';
import { loadRoadGeometry } from './lib/loadRoadGeometry.js';
import { resolveProjectPath } from './lib/projectPaths.js';

/** Decimal places kept in the JSON: millimetres for lengths, finer for angles and curvature. */
const DECIMALS = Object.freeze({ s: 3, x: 3, y: 3, z: 3, headingRad: 5, leftHalfWidth: 3, rightHalfWidth: 3, curvature: 6 });

const [jsonPath = resolveProjectPath(ASSET_PATHS.centreline), pngPath = resolveProjectPath('docs/centreline.png')] = process.argv.slice(2);

const { road: triangles, barriers } = await loadRoadGeometry(CENTRELINE_BUILD);

const scale = TRACK.metresPerSourceUnit;
const centreline = buildCentreline({
  triangles,
  barriers,
  guide: guideWaypoints(LAP_WAYPOINTS, ROUTE_PLACES, CENTRELINE_BUILD.routeChoices).map((point) => point.map((value) => value * scale)),
  start: TRACK.startLine.source.map((value) => value * scale),
  config: CENTRELINE_BUILD,
});

const rounded = {
  lapLength: +centreline.lapLength.toFixed(DECIMALS.s),
  samples: centreline.samples.map((sample) =>
    Object.fromEntries(Object.entries(DECIMALS).map(([key, places]) => [key, +sample[key].toFixed(places)]))),
};

// Validate what is written, not what was computed before rounding.
const spans = createRoadSpans(triangles, CENTRELINE_BUILD.spans, barriers);
const report = describeCentreline(rounded, (x, z) => spans.heightAt(x, z) !== null, CENTRELINE_BUILD.review);

const lines = rounded.samples.map((sample) => '    ' + JSON.stringify(sample));
await writeFile(jsonPath, `{\n  "lapLength": ${rounded.lapLength},\n  "samples": [\n${lines.join(',\n')}\n  ]\n}\n`);
await sharp(Buffer.from(plotCentreline(triangles, rounded, report))).png().toFile(pngPath);

const [first] = rounded.samples;
const last = rounded.samples.at(-1);
const turn = Math.abs(Math.atan2(Math.sin(first.headingRad - last.headingRad), Math.cos(first.headingRad - last.headingRad)));
const show = (runs) => runs.length
  ? runs.map(({ fromS, toS, extremeWidth }) => `  s ${fromS.toFixed(0)} to ${toS.toFixed(0)} m, extreme ${extremeWidth.toFixed(1)} m`).join('\n')
  : '  none';
console.log(`samples            ${rounded.samples.length}
lap length         ${rounded.lapLength} m
on asphalt         ${(report.onAsphaltFraction * 100).toFixed(2)} %
width min/med/max  ${report.width.min.toFixed(2)} / ${report.width.median.toFixed(2)} / ${report.width.max.toFixed(2)} m
largest jump       ${report.largestJumpM.toFixed(3)} m
closure gap        ${report.closureGapM.toFixed(3)} m, heading change ${(turn * 180 / Math.PI).toFixed(2)} deg
s = 0              x ${first.x}, y ${first.y}, z ${first.z}, heading ${first.headingRad} rad (${(first.headingRad * 180 / Math.PI).toFixed(2)} deg)
under ${CENTRELINE_BUILD.review.narrowBelowM} m wide:
${show(report.narrow)}
over ${CENTRELINE_BUILD.review.wideAboveM} m wide:
${show(report.wide)}`);
if (report.onAsphaltFraction !== 1) {
  console.error('FAILED: not every sample is on asphalt');
  process.exitCode = 1;
}
