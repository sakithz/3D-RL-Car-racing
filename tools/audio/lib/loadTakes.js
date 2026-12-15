import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ANALYSIS } from '../config.js';
import { decodeToMono } from './decode.js';
import { analyseEngineTake, analyseLoopTake, analyseOneShotTake } from './analyseTake.js';
import { engineChecks, loopChecks, oneShotChecks } from './checks.js';
import { ONE_SHOTS, SHARED_LOOPS } from './buildSelection.js';

/** Kind of take from its clip name. */
export function kindOf(clip) {
  if (ONE_SHOTS.includes(clip)) return 'oneshot';
  if (SHARED_LOOPS.includes(clip)) return 'loop';
  if (/\/engine_(idle|low|mid|high)$/.test(clip)) return 'engine';
  throw new Error(`Unknown clip kind: ${clip}`);
}

/** Reads generatedManifest.json and returns the raw take list. */
export function readManifestTakes(root) {
  const manifest = JSON.parse(readFileSync(resolve(root, 'assets/audio/generatedManifest.json'), 'utf8'));
  return manifest.clips.map((c) => ({ clip: c.name, file: c.file, take: c.take, length: c.length }));
}

/** Decodes and analyses every take. Missing files are reported, not fatal. */
export function analyseAll(root, log = () => {}) {
  const takes = [];
  const missing = [];
  for (const item of readManifestTakes(root)) {
    const path = resolve(root, item.file);
    if (!existsSync(path)) {
      missing.push(item.file);
      continue;
    }
    log(`analysing ${item.file}`);
    const kind = kindOf(item.clip);
    const samples = decodeToMono(path, ANALYSIS.sampleRateHz);
    const metrics =
      kind === 'engine' ? analyseEngineTake(samples) : kind === 'loop' ? analyseLoopTake(samples) : analyseOneShotTake(samples);
    const checks =
      kind === 'engine' ? engineChecks(metrics) : kind === 'loop' ? loopChecks(metrics) : oneShotChecks(metrics);
    takes.push({ clip: item.clip, file: item.file, take: item.take, kind, metrics, checks });
  }
  return { takes, missing };
}
