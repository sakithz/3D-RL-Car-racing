import { stat } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP, KHRMaterialsSpecular } from '@gltf-transform/extensions';
import { ASSET_PATHS, TRACK } from '../src/config.js';
import { bakeVisualTrack } from './lib/bakeVisualTrack.js';
import { buildCollisionDocument } from './lib/buildCollisionDocument.js';
import { readCollisionManifest, validateManifest } from './lib/collisionManifest.js';
import { resolveProjectPath } from './lib/projectPaths.js';
import { readTrackDocument } from './lib/readTrackDocument.js';
import { listTrackMeshes } from './lib/trackMeshes.js';

const MANIFEST_PATH = 'tools/config/collisionManifest.json';
const BYTES_PER_MB = 1024 * 1024;

const megabytes = async (filePath) => `${((await stat(filePath)).size / BYTES_PER_MB).toFixed(2)} MB`;

async function main() {
  const rawPath = resolveProjectPath(ASSET_PATHS.rawTrack);
  const manifest = await readCollisionManifest(resolveProjectPath(MANIFEST_PATH));

  // The collision file is built from the untouched source, in source units, then scaled.
  const sourceForCollision = await readTrackDocument(rawPath);
  const trackMeshes = listTrackMeshes(sourceForCollision);
  validateManifest(manifest, trackMeshes);

  const { document: collision, report } = buildCollisionDocument(trackMeshes, manifest, TRACK.metresPerSourceUnit);
  const collisionPath = resolveProjectPath(ASSET_PATHS.processedCollision);
  await new NodeIO().write(collisionPath, collision);

  const visual = await bakeVisualTrack(await readTrackDocument(rawPath), TRACK.metresPerSourceUnit);
  const visualPath = resolveProjectPath(ASSET_PATHS.processedTrack);
  await new NodeIO().registerExtensions([KHRMaterialsSpecular, EXTTextureWebP]).write(visualPath, visual);

  console.log(`Scale applied: ${TRACK.metresPerSourceUnit} m per source unit`);
  console.log('Collision triangles by group:', report.triangles);
  console.log('Triangles removed by region:', report.removedByRegion);
  console.log('Near-road rule (kept / dropped):', report.nearRoad);
  const { filled, wedges, steps, unresolved } = report.seams;
  console.log(`Seams filled: ${filled.count} (${filled.length.toFixed(1)} m); wedges closed on the racing line: ${wedges.count}; height steps not filled: ${steps.length}; unresolved ends: ${unresolved.length}`);
  console.log(`${ASSET_PATHS.processedTrack}: ${await megabytes(visualPath)}`);
  console.log(`${ASSET_PATHS.processedCollision}: ${await megabytes(collisionPath)}`);
}

await main();
