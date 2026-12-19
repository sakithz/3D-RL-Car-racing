/**
 * Reference-driver CLI.
 *
 *   node tools/referenceBot.js lap [--aLatMax 12.8] [--margin 0.6]
 *   node tools/referenceBot.js evaluate [--count 10] [--seed 20261219]
 *   node tools/referenceBot.js record [--laps 20] [--output runs/reference-driver-imitation.jsonl]
 *   node tools/referenceBot.js plot [--output docs/reference-speed-profile.svg]
 *   node tools/referenceBot.js references [--output src/ui/lapReferences.json]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ASSET_PATHS } from '../src/config.js';
import { resolveProjectPath } from './lib/projectPaths.js';
import { runLap } from './lib/lapRun.js';
import {
  REFERENCE_EVALUATION_CONFIG,
  createReferenceLapRunner,
  evaluateReferenceRandomStarts,
} from './lib/referenceRun.js';
import { REFERENCE_RECORDING_CONFIG, recordReferenceDataset } from './lib/referenceRecording.js';
import { SPEED_PROFILE_CONFIG } from './lib/speedProfile.js';
import { SPEED_PROFILE_PLOT_CONFIG, renderSpeedProfileSvg } from './lib/speedProfilePlot.js';

const DEFAULT_PLOT_PATH = 'docs/reference-speed-profile.svg';
const DEFAULT_LAP_REFERENCES_PATH = 'src/ui/lapReferences.json';
const PURE_PURSUIT_REFERENCE_SPEED_MS = 16;

function usage() {
  return `Usage: node tools/referenceBot.js <command> [options]

Commands:
  lap        Run one standing-start lap and print its JSON summary.
  evaluate   Run seeded random-start laps and print clean rate / times.
  record     Record clean random-start laps (clean and noisy actions) as JSONL.
  plot       Run a standing lap and write the speed-profile SVG.
  references Run the chart reference laps and write their times as JSON.

Options:
  --aLatMax <m/s^2>              Override SPEED_PROFILE_CONFIG.aLatMaxMps2 (default ${SPEED_PROFILE_CONFIG.aLatMaxMps2})
  --margin <fraction>            Override SPEED_PROFILE_CONFIG.brakingMargin (default ${SPEED_PROFILE_CONFIG.brakingMargin})
  --count <n>                    evaluate lap count (default ${REFERENCE_EVALUATION_CONFIG.lapCount})
  --seed <n>                     evaluate start seed (default ${REFERENCE_EVALUATION_CONFIG.seed})
  --laps <n>                     record laps per condition (default ${REFERENCE_RECORDING_CONFIG.lapCount})
  --steerNoise <std>             record noisy steer std (default ${REFERENCE_RECORDING_CONFIG.steerNoiseStd})
  --throttleBrakeNoise <std>     record noisy throttleBrake std (default ${REFERENCE_RECORDING_CONFIG.throttleBrakeNoiseStd})
  --output <path>                record/plot/references output path
`;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith('--')) throw new Error(`Unexpected argument "${token}"`);
    const key = token.slice(2);
    const next = rest[index + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      index += 1;
    }
  }
  return { command, flags };
}

function numberFlag(flags, key, fallback) {
  if (!(key in flags)) return fallback;
  const value = Number(flags[key]);
  if (!Number.isFinite(value)) throw new Error(`--${key} must be a finite number, got ${flags[key]}`);
  return value;
}

function integerFlag(flags, key, fallback) {
  const value = numberFlag(flags, key, fallback);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${key} must be a positive integer, got ${value}`);
  return value;
}

function speedConfigFromFlags(flags) {
  return {
    ...SPEED_PROFILE_CONFIG,
    aLatMaxMps2: numberFlag(flags, 'aLatMax', SPEED_PROFILE_CONFIG.aLatMaxMps2),
    brakingMargin: numberFlag(flags, 'margin', SPEED_PROFILE_CONFIG.brakingMargin),
  };
}

function recordingConfigFromFlags(flags) {
  return {
    ...REFERENCE_RECORDING_CONFIG,
    lapCount: integerFlag(flags, 'laps', REFERENCE_RECORDING_CONFIG.lapCount),
    steerNoiseStd: numberFlag(flags, 'steerNoise', REFERENCE_RECORDING_CONFIG.steerNoiseStd),
    throttleBrakeNoiseStd: numberFlag(flags, 'throttleBrakeNoise', REFERENCE_RECORDING_CONFIG.throttleBrakeNoiseStd),
  };
}

async function loadScene() {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const bytes = await io.writeBinary(await io.read(resolveProjectPath(ASSET_PATHS.processedCollision)));
  const { scene } = await new GLTFLoader().parseAsync(bytes.slice().buffer, '');
  return scene;
}

function summarizeLap(result) {
  const { trace, pairs, ...summary } = result;
  return summary;
}

const { command, flags } = parseArgs(process.argv.slice(2));
if (!command || command === 'help' || command === '--help' || flags.help) {
  console.log(usage());
  process.exit(0);
}

const speedConfig = speedConfigFromFlags(flags);
const scene = await loadScene();
const runner = await createReferenceLapRunner({ scene, speedConfig });

try {
  if (command === 'lap') {
    const result = runner.runLap();
    console.log(JSON.stringify(summarizeLap(result), null, 2));
  } else if (command === 'evaluate') {
    const summary = evaluateReferenceRandomStarts({
      runner,
      lapCount: integerFlag(flags, 'count', REFERENCE_EVALUATION_CONFIG.lapCount),
      seed: numberFlag(flags, 'seed', REFERENCE_EVALUATION_CONFIG.seed),
    });
    console.log(JSON.stringify(summary, null, 2));
  } else if (command === 'record') {
    const recordingConfig = recordingConfigFromFlags(flags);
    const outputPath = resolve(process.cwd(), flags.output ?? REFERENCE_RECORDING_CONFIG.outputPath);
    const summary = await recordReferenceDataset({
      runner,
      outputPath,
      config: recordingConfig,
      onProgress(event) {
        if (event.type === 'discard') {
          console.error(`[discard] ${event.condition} attempt ${event.attempt}: ${event.cause} at s=${event.s} m (${event.speedMps} m/s)`);
        } else {
          console.error(`[recorded] ${event.condition} ${event.lap}/${event.total} (attempt ${event.attempt}) ${event.timeS.toFixed(2)} s`);
        }
      },
    });
    console.log(JSON.stringify(summary, null, 2));
  } else if (command === 'plot') {
    const outputPath = resolve(process.cwd(), flags.output ?? DEFAULT_PLOT_PATH);
    const result = runner.runLap({ trace: true });
    const status = result.clean ? 'Clean standing lap' : `Failed (${result.cause})`;
    const subtitle = `${status}: ${result.timeS.toFixed(2)} s, top ${result.topSpeedMps.toFixed(1)} m/s, average ${result.averageSpeedMps.toFixed(1)} m/s, a_lat_max ${speedConfig.aLatMaxMps2} m/s^2, braking margin ${speedConfig.brakingMargin}`;
    const svg = renderSpeedProfileSvg({
      profile: runner.speedProfile,
      trace: result.trace,
      subtitle,
      config: SPEED_PROFILE_PLOT_CONFIG,
    });
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, svg, 'utf8');
    console.log(JSON.stringify({ outputPath, ...summarizeLap(result) }, null, 2));
  } else if (command === 'references') {
    const outputPath = resolve(process.cwd(), flags.output ?? DEFAULT_LAP_REFERENCES_PATH);
    const speedProfileLap = runner.runLap();
    if (!speedProfileLap.clean) {
      throw new Error(`Speed-profile reference lap was not clean: ${speedProfileLap.cause}`);
    }
    const purePursuitLap = await runLap({
      scene,
      targetSpeed: PURE_PURSUIT_REFERENCE_SPEED_MS,
      lamps: true,
    });
    if (!purePursuitLap.finished || purePursuitLap.failures.length) {
      throw new Error('The pure-pursuit reference lap was not clean');
    }
    const references = [
      {
        id: 'speed-profile',
        label: 'Speed-profile bot',
        kind: 'speed-profile',
        lamps: false,
        seconds: speedProfileLap.timeS,
      },
      {
        id: 'pure-pursuit-16',
        label: `Bot ${PURE_PURSUIT_REFERENCE_SPEED_MS} m/s`,
        kind: 'pure-pursuit',
        speedMs: PURE_PURSUIT_REFERENCE_SPEED_MS,
        lamps: true,
        seconds: purePursuitLap.timeS,
      },
    ];
    const document = {
      generatedBy: 'node tools/referenceBot.js references',
      references,
    };
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify({ outputPath, references }, null, 2));
  } else {
    throw new Error(`Unknown command "${command}"\n\n${usage()}`);
  }
} finally {
  runner.dispose();
}
