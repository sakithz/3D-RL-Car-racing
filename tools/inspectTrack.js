import { ASSET_PATHS, TRACK } from '../src/config.js';
import { SURFACE } from '../src/track/surfaceTypes.js';
import { KNOWN_UNITS, SPA_REFERENCE } from './lib/spaReference.js';
import { estimateMetresPerUnit } from './lib/estimateMetresPerUnit.js';
import { heading, formatVector, round } from './lib/formatReport.js';
import { extentsOf, measureOrientation } from './lib/measureOrientation.js';
import { measureRoadScale } from './lib/measureRoadScale.js';
import { resolveProjectPath } from './lib/projectPaths.js';
import { readTrackDocument } from './lib/readTrackDocument.js';
import { groupBySurface, listTrackMeshes } from './lib/trackMeshes.js';
import { worldTriangles } from './lib/worldTriangles.js';
import { writeMeasurements } from './lib/writeMeasurements.js';

function printSurfaceGroups(groups) {
  console.log(heading('Meshes grouped by surface'));
  for (const [surface, meshes] of groups) {
    console.log(`\n${surface} (${meshes.length})`);
    for (const { node, materialName } of meshes) console.log(`  ${node.getName()}  ${materialName}`);
  }
}

function printOrientation(orientation) {
  const { min, max } = orientation.extents;
  console.log(heading('Orientation (after node transforms)'));
  console.log(`Average road surface normal: ${formatVector(orientation.meanRoadNormal)}`);
  console.log(`Up axis: ${orientation.upAxis}`);
  console.log(`Road extent X: ${round(min[0], 0)} to ${round(max[0], 0)}`);
  console.log(`Road extent Y (height): ${round(min[1], 0)} to ${round(max[1], 0)}  (range ${round(max[1] - min[1], 0)})`);
  console.log(`Road extent Z: ${round(min[2], 0)} to ${round(max[2], 0)}`);
}

function printScale(scale, estimates) {
  const { roadWidth, lapLengthChord, lapLengthCellSteps } = scale;
  const { min, max } = SPA_REFERENCE.roadWidthMetres;
  console.log(heading('Scale, two independent ways'));
  console.log(`Road width, source units: p10 ${round(roadWidth.p10)}, median ${round(roadWidth.median)}, p90 ${round(roadWidth.p90)}`);
  console.log(`Lap length, source units: ${round(lapLengthChord, 0)} (chord) / ${round(lapLengthCellSteps, 0)} (cell steps, overestimates)`);

  const { fromRoadWidth, fromLapLength, fromHeightRange } = estimates;
  console.log('\nMetres per source unit implied by:');
  console.log(`  (a) road width ${min}-${max} m: ${round(fromRoadWidth.min, 3)} to ${round(fromRoadWidth.max, 3)}`);
  console.log(`  (b) lap length ${SPA_REFERENCE.lapLengthMetres} m: ${round(fromLapLength, 3)}`);
  console.log(`  (c) height range about ${SPA_REFERENCE.elevationRangeMetres} m (rough cross-check): ${round(fromHeightRange, 3)}`);

  console.log('\nIf the unit were one of these, the lap would measure:');
  for (const { name, unitsPerMetre } of KNOWN_UNITS) {
    console.log(`  ${name}: ${round(lapLengthChord / unitsPerMetre, 0)} m, road ${round(roadWidth.median / unitsPerMetre, 1)} m wide`);
  }
}

function printUnclassified(groups) {
  console.log(heading('Needs a human decision'));
  for (const surface of [SURFACE.BARRIER_CANDIDATE, SURFACE.UNCLASSIFIED]) {
    const names = (groups.get(surface) ?? []).map(({ materialName }) => materialName);
    console.log(`${surface}: ${names.join(', ') || 'none'}`);
  }
}

const document = await readTrackDocument(resolveProjectPath(ASSET_PATHS.rawTrack));
const meshes = listTrackMeshes(document);
const groups = groupBySurface(meshes);
const roadTriangles = (groups.get(SURFACE.ROAD) ?? []).flatMap(({ node }) => worldTriangles(node));

printSurfaceGroups(groups);
const orientation = measureOrientation(roadTriangles);
printOrientation(orientation);
const heightRange = orientation.extents.max[1] - orientation.extents.min[1];
const scale = measureRoadScale(roadTriangles);
const modelExtents = extentsOf(meshes.flatMap(({ node }) => worldTriangles(node)));
const modelSize = modelExtents.max.map((value, axis) => value - modelExtents.min[axis]);
const metresPerUnit = estimateMetresPerUnit(scale, heightRange);
printScale(scale, metresPerUnit);
printUnclassified(groups);

await writeMeasurements(resolveProjectPath(ASSET_PATHS.measurements), {
  note: 'Measured from the raw model, in source units. The scale in decidedMetresPerSourceUnit was chosen from these numbers.',
  decidedMetresPerSourceUnit: TRACK.metresPerSourceUnit,
  modelSizeUnits: modelSize,
  upAxis: orientation.upAxis,
  meanRoadNormal: orientation.meanRoadNormal,
  sourceUnits: {
    roadWidth: scale.roadWidth,
    lapLength: scale.lapLengthChord,
    heightRange,
  },
  metresPerSourceUnit: metresPerUnit,
});
console.log(`\nWrote ${ASSET_PATHS.measurements}`);
