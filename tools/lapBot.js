/**
 * Runs the pure-pursuit bot for a full lap and prints the result, plus the lamp posts near the road.
 *
 *   npm run track:lapbot                 20 and 40 m/s, with and without lamp posts
 */
import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ASSET_PATHS } from '../src/config.js';
import { loadCentreline } from '../src/track/centreline.js';
import { lampsNearCentreline } from './lib/lampsNearCentreline.js';
import { runLap } from './lib/lapRun.js';
import { resolveProjectPath } from './lib/projectPaths.js';

const TARGET_SPEEDS_MS = [20, 40];
const LAMP_MARGIN_M = 1;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const bytes = await io.writeBinary(await io.read(resolveProjectPath(ASSET_PATHS.processedCollision)));
const { scene } = await new GLTFLoader().parseAsync(bytes.slice().buffer, '');

for (const targetSpeed of TARGET_SPEEDS_MS) {
  for (const lamps of [true, false]) {
    const { finished, timeS, failures, impacts } = await runLap({ scene, targetSpeed, lamps });
    const outcome = failures.length
      ? `${finished ? 'reached the end' : 'did not reach the end'} with ${failures.length} failure(s)`
      : 'clean lap';
    console.log(`\n${targetSpeed} m/s, lamp posts ${lamps ? 'on' : 'removed'}: ${outcome}, ${timeS.toFixed(1)} s, impacts ${JSON.stringify(impacts)}`);
    for (const f of failures) {
      console.log(`  s ${f.s.toFixed(0).padStart(4)} m   x ${f.x.toFixed(0).padStart(5)}   z ${f.z.toFixed(0).padStart(5)}   ${(f.speed).toFixed(1).padStart(5)} m/s   ${f.cause}`);
    }
  }
}

const posts = JSON.parse(await readFile(resolveProjectPath('assets/processed/road-lamps.json'), 'utf8'));
const near = lampsNearCentreline(loadCentreline(), posts, LAMP_MARGIN_M);
console.log(`\nlamp posts within half-width + ${LAMP_MARGIN_M} m of the centreline: ${near.length} of ${posts.length} (${near.filter((p) => p.onAsphalt).length} on the asphalt)`);
for (const p of near) {
  console.log(`  #${String(p.index).padStart(3)}   s ${p.s.toFixed(0).padStart(4)} m   x ${p.x.toFixed(1).padStart(6)}   z ${p.z.toFixed(1).padStart(7)}   ${p.offsetM.toFixed(1).padStart(4)} m ${p.side.padEnd(5)}   edge at ${p.halfWidthM.toFixed(1)} m   ${p.onAsphalt ? 'on asphalt' : 'in margin'}`);
}
