/**
 * The speed-profile bot's time through a training segment, from the same perturbed starts that
 * python/evaluate.py --perturbed uses. Also runs one clean lap from the start line as a check.
 *
 *   node tools/segmentBotTimes.js [--count 50] [--seed 20261219] [--segments kemmel,combes]
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ASSET_PATHS, PHYSICS } from '../src/config.js';
import { ACTION_MAPPER_CONFIG } from '../src/rl/actionMapper.js';
import { TRAINING_SEGMENTS } from '../src/rl/trainingSegment.js';
import { halfWidthsAt } from '../src/track/centreline.js';
import { resolveProjectPath } from './lib/projectPaths.js';
import { PERTURBED_START_CONFIG, perturbedStarts } from './lib/perturbedStarts.js';
import { REFERENCE_RUN_CONFIG, createReferenceLapRunner } from './lib/referenceRun.js';

const argValue = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : process.argv[index + 1];
};
const count = Number(argValue('count', 50));
const seed = Number(argValue('seed', 20261219));
const names = argValue('segments', 'kemmel,combes').split(',');

async function loadScene() {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const bytes = await io.writeBinary(await io.read(resolveProjectPath(ASSET_PATHS.processedCollision)));
  const { scene } = await new GLTFLoader().parseAsync(bytes.slice().buffer, '');
  return scene;
}

/** Seconds per contract decision. */
const decisionSeconds = REFERENCE_RUN_CONFIG.decisionTicks * PHYSICS.timeStepSeconds;
const runner = await createReferenceLapRunner({ scene: await loadScene() });
try {
  const lap = runner.runLap();
  const report = {
    fullLapFromStartLine: { finished: lap.finished, timeS: Number(lap.timeS.toFixed(3)) },
    perturbedStarts: { count, seed, config: PERTURBED_START_CONFIG },
    segments: {},
  };
  for (const name of names) {
    const segment = TRAINING_SEGMENTS[name];
    const lengthM = segment.toS - segment.fromS;
    const starts = perturbedStarts({ segment, count, seed, halfWidthsAt });
    const times = [];
    const causes = {};
    for (const start of starts) {
      const result = runner.runLap({ start, trace: true });
      // Decision k ends at time k * decisionSeconds; the first sample past the segment length gives the time.
      const hit = result.trace.findIndex((sample) => sample.distanceM >= lengthM);
      if (hit === -1) {
        causes[result.cause ?? 'none'] = (causes[result.cause ?? 'none'] ?? 0) + 1;
      } else {
        times.push(hit * decisionSeconds);
      }
    }
    const mean = times.reduce((sum, t) => sum + t, 0) / times.length;
    report.segments[name] = {
      fromS: segment.fromS, toS: segment.toS, lengthM,
      completed: times.length, starts: starts.length, causesOfNonCompletion: causes,
      meanTimeS: Number(mean.toFixed(3)), minTimeS: Number(Math.min(...times).toFixed(3)),
      maxTimeS: Number(Math.max(...times).toFixed(3)),
    };
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  runner.dispose();
}
