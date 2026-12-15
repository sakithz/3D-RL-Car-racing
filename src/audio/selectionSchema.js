import { ENGINE_LOOPS } from './audioConfig.js';

/** Every clip the game plays. Keep in step with the voices in audioSystem.js. */
export const REQUIRED_CLIPS = Object.freeze([
  ...Object.values(ENGINE_LOOPS).flatMap((loops) => Object.values(loops).map((l) => l.clip)),
  'r34/turbo_blowoff',
  'shared/tyre_squeal_loop',
  'shared/skid_gravel_loop',
  'shared/skid_grass_loop',
  'shared/kerb_rumble_loop',
  'shared/wind_loop',
  'shared/impact_thump',
  'shared/wall_scrape',
]);

/**
 * Checks selection.json against the manifest. Returns a list of problems, empty when valid.
 * @param {{ clips: Record<string, { selected: string, override: string | null }> }} selection
 * @param {{ clips: { name: string, file: string }[] }} manifest
 */
export function validateSelection(selection, manifest) {
  const problems = [];
  if (!selection || typeof selection !== 'object' || typeof selection.clips !== 'object') {
    return ['selection has no clips object'];
  }
  const files = new Set(manifest.clips.map((c) => c.file));
  for (const clip of REQUIRED_CLIPS) {
    const entry = selection.clips[clip];
    if (!entry) {
      problems.push(`${clip}: no pick`);
      continue;
    }
    if (typeof entry.selected !== 'string' || !files.has(entry.selected)) {
      problems.push(`${clip}: picked file is not in the manifest (${entry.selected})`);
    }
    if (entry.override != null && !files.has(entry.override)) {
      problems.push(`${clip}: override is not in the manifest (${entry.override})`);
    }
  }
  return problems;
}

/** Each loop's reference RPM must be a positive number, or the mix cannot work. */
export function validateEngineReferences(loops) {
  const problems = [];
  for (const [car, set] of Object.entries(loops)) {
    for (const [step, loop] of Object.entries(set)) {
      if (!(loop.referenceRpm > 0)) problems.push(`${car} ${step}: reference RPM must be above zero`);
    }
  }
  return problems;
}
