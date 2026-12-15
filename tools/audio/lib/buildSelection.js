import {
  CARS,
  ENGINE_SELECTION,
  ENGINE_STEPS,
  ONESHOT_SELECTION,
  SHARED_SELECTION,
} from '../config.js';
import {
  engineTakeScore,
  loopScore,
  oneShotScore,
  rankEngineCombos,
  rankTakes,
  runnerUpFor,
} from './selectTakes.js';

export const SHARED_LOOPS = Object.freeze([
  'shared/tyre_squeal_loop',
  'shared/skid_gravel_loop',
  'shared/skid_grass_loop',
  'shared/kerb_rumble_loop',
  'shared/wind_loop',
]);
export const ONE_SHOTS = Object.freeze(['shared/impact_thump', 'shared/wall_scrape', 'r34/turbo_blowoff']);

/** How many of the best engine combinations go into the report. */
const COMBO_REPORT_COUNT = 5;

const referenceRpmOf =(hz, car) => Math.round((hz * 60) / ENGINE_SELECTION.firingsPerRevolution[car]);

/** Failed-check names as short strings for the report. */
const failureText = (take) => take.checks.failures.map((f) => `${f.check} ${f.value} (limit ${f.limit})`);

function entry(take, extra) {
  return {
    selected: take.file,
    ...extra,
  };
}

/** Picks for one car's four engine loops, from the best combination. */
function engineEntries(car, takes, previous) {
  const byStep = Object.fromEntries(ENGINE_STEPS.map((step) => [step, takes.filter((t) => t.clip === `${car}/engine_${step}`)]));
  const missing = ENGINE_STEPS.filter((step) => byStep[step].length === 0);
  if (missing.length) return { entries: {}, combos: [], error: `${car}: no takes for ${missing.join(', ')}` };
  const combos = rankEngineCombos(byStep, ENGINE_STEPS, ENGINE_SELECTION);
  const best = combos[0];
  const entries = {};
  for (const step of ENGINE_STEPS) {
    const clip = `${car}/engine_${step}`;
    const chosenTake = byStep[step].find((t) => t.file === best.files[step]);
    const runnerUp = runnerUpFor(byStep[step], chosenTake.file, (t) => engineTakeScore(t, ENGINE_SELECTION.weights));
    const hz = chosenTake.metrics.pitch.referenceHz;
    const notes = [];
    if (!best.orderOk) notes.push('pitch steps do not climb with enough spacing in the best combination');
    if (!chosenTake.checks.passed) notes.push(...failureText(chosenTake));
    entries[clip] = entry(chosenTake, {
      runnerUp: runnerUp?.file ?? null,
      referenceHz: Math.round(hz * 100) / 100,
      referenceRpm: referenceRpmOf(hz, car),
      passesChecks: chosenTake.checks.passed,
      flags: notes,
      reason: `Best ${car} idle-to-high combination: score ${best.score.toFixed(2)}, timbre spread ${best.timbreSpread.toFixed(1)}, step gaps ${best.gapsCents.join('/')} cents.`,
    });
  }
  return { entries, combos, error: null };
}

/** Picks for a group of single loops or one-shots, ranked by a score function. */
function rankedEntries(keys, takes, scoreOf, reasonOf) {
  const entries = {};
  const errors = [];
  for (const clip of keys) {
    const list = takes.filter((t) => t.clip === clip);
    if (list.length === 0) {
      errors.push(`${clip}: no takes found`);
      continue;
    }
    const ranked = rankTakes(list, scoreOf);
    const [best] = ranked;
    const runnerUp = ranked[1] ?? null;
    entries[clip] = entry(best, {
      runnerUp: runnerUp?.file ?? null,
      passesChecks: best.checks.passed,
      flags: failureText(best),
      reason: reasonOf(best, list.length),
    });
  }
  return { entries, errors };
}

/**
 * Builds selection.json content from analysed takes.
 * An override in `previous` always wins over the automatic pick.
 * @param {object[]} takes  { clip, file, take, kind, metrics, checks }
 * @param {Record<string, { override?: string | null }>} previous
 */
export function buildSelection(takes, previous = {}) {
  const clips = {};
  const errors = [];
  const engineCombos = {};
  for (const car of CARS) {
    const result = engineEntries(car, takes, previous);
    if (result.error) errors.push(result.error);
    Object.assign(clips, result.entries);
    engineCombos[car] = { top: result.combos.slice(0, COMBO_REPORT_COUNT) };
  }
  const shared = rankedEntries(
    SHARED_LOOPS,
    takes,
    (t) => loopScore(t, SHARED_SELECTION.weights),
    (best, n) => `Best of ${n} by seam, loudness range and ramp (seam ${best.metrics.seam.score.toFixed(2)}, range ${best.metrics.rangeDb.toFixed(1)} dB).`,
  );
  const oneShot = rankedEntries(
    ONE_SHOTS,
    takes,
    (t) => oneShotScore(t, ONESHOT_SELECTION.weights),
    (best, n) => `Best of ${n} by onset ${best.metrics.onsetSec.toFixed(3)} s, tail ${best.metrics.tailDb.toFixed(1)} dB, rise ${best.metrics.riseAfterPeakDb.toFixed(1)} dB.`,
  );
  Object.assign(clips, shared.entries, oneShot.entries);
  errors.push(...shared.errors, ...oneShot.errors);

  for (const [clip, picked] of Object.entries(clips)) {
    const override = previous[clip]?.override ?? null;
    const exists = takes.some((t) => t.file === override);
    picked.override = override;
    picked.source = override ? 'override' : 'auto';
    if (override) {
      const automatic = picked.selected;
      if (!exists) picked.flags = [...picked.flags, `override file not among analysed takes: ${override}`];
      picked.automatic = automatic;
      picked.selected = override;
      picked.reason = `Override set by hand. Automatic pick was ${automatic}.`;
    }
  }

  return { clips, errors, engineCombos, takeCount: takes.length };
}
