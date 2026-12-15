import { RULES } from '../config.js';

/** One failed check: name, measured value, and the limit it broke. */
function check(failures, name, value, limit, ok) {
  if (!ok) failures.push({ check: name, value: round(value), limit });
}

const round = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);

function commonChecks(m, failures) {
  check(failures, 'clipping', m.clippedSamples, 0, m.clippedSamples === 0);
  check(failures, 'leading silence (s)', m.leadingSilenceSec, RULES.maxLeadingSilenceSec, m.leadingSilenceSec <= RULES.maxLeadingSilenceSec);
  check(failures, 'trailing silence (s)', m.trailingSilenceSec, RULES.maxTrailingSilenceSec, m.trailingSilenceSec <= RULES.maxTrailingSilenceSec);
}

function loudnessChecks(m, failures) {
  check(failures, 'loudness ramp (dB)', m.rampDb, RULES.maxRampDb, m.rampDb <= RULES.maxRampDb);
  check(failures, 'loudness range (dB)', m.rangeDb, RULES.maxRangeDb, m.rangeDb <= RULES.maxRangeDb);
  check(failures, 'dropout (dB)', m.dropoutDb, RULES.maxDropoutDb, m.dropoutDb <= RULES.maxDropoutDb);
}

/** Engine loops: no rev up or down, no gear-change step, plus the shared loudness and clipping checks. */
export function engineChecks(m) {
  const failures = [];
  const driftOver = Math.max(m.pitch.driftCents, Math.abs(m.pitch.slopeCentsPerSec * m.durationSec));
  check(failures, 'pitch drift (cents)', driftOver, RULES.maxDriftCents, driftOver <= RULES.maxDriftCents);
  check(failures, 'pitch step (cents)', m.pitch.maxStepCents, RULES.maxStepCents, m.pitch.maxStepCents <= RULES.maxStepCents);
  loudnessChecks(m, failures);
  commonChecks(m, failures);
  return { passed: failures.length === 0, failures };
}

/** Shared loops: loudness stability, clipping and silence. */
export function loopChecks(m) {
  const failures = [];
  loudnessChecks(m, failures);
  commonChecks(m, failures);
  return { passed: failures.length === 0, failures };
}

/** One-shots: fast onset, clean decay without a second rise, no clipping. */
export function oneShotChecks(m) {
  const failures = [];
  check(failures, 'onset (s)', m.onsetSec, RULES.maxOnsetSec, m.onsetSec <= RULES.maxOnsetSec);
  check(failures, 'tail level (dB re peak)', m.tailDb, RULES.maxTailDb, m.tailDb <= RULES.maxTailDb);
  check(failures, 'rise after peak (dB)', m.riseAfterPeakDb, RULES.maxRiseAfterPeakDb, m.riseAfterPeakDb <= RULES.maxRiseAfterPeakDb);
  commonChecks(m, failures);
  return { passed: failures.length === 0, failures };
}
