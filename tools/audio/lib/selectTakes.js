import { centsBetween } from './pitch.js';
import { euclidean } from './timbre.js';

/**
 * Selection works on takes of the form { file, take, metrics, checks: { passed, failures } }.
 * Lower scores are better everywhere.
 */

/** Score for one engine take on its own: seam, pitch drift and loudness range. Used for runner-ups. */
export function engineTakeScore(take, weights) {
  const m = take.metrics;
  return m.seam.score * weights.seam + m.pitch.driftCents * weights.driftCents + m.rangeDb * weights.rangeDb;
}

/** Pairwise timbre spread across the step set: sum of MFCC distances over all pairs. */
export function timbreSpread(takes) {
  let total = 0;
  for (let i = 0; i < takes.length; i++) {
    for (let j = i + 1; j < takes.length; j++) {
      total += euclidean(takes[i].metrics.mfcc, takes[j].metrics.mfcc);
    }
  }
  return total;
}

/**
 * True when the pitches climb idle to high, with at least minStepCents between neighbours,
 * and the spectral centroid climbs too. Returns the gaps in cents for the report.
 */
export function stepOrder(takes, minStepCents) {
  const gaps = [];
  let ok = true;
  for (let i = 1; i < takes.length; i++) {
    const prev = takes[i - 1].metrics;
    const cur = takes[i].metrics;
    const gap = centsBetween(prev.pitch.referenceHz, cur.pitch.referenceHz);
    gaps.push(Math.round(gap));
    if (!(gap >= minStepCents)) ok = false;
    if (!(cur.centroidHz > prev.centroidHz)) ok = false;
  }
  return { ok, gapsCents: gaps };
}

/**
 * Best idle/low/mid/high combination for one car.
 * Combinations that break the step order come after those that keep it. Within each group,
 * combinations with fewer failed checks come first, then lower total score.
 * @param {Record<string, object[]>} takesByStep  e.g. { idle: [...], low: [...], mid: [...], high: [...] }
 * @param {string[]} steps  step names in rising order
 */
export function rankEngineCombos(takesByStep, steps, config) {
  const combos = [];
  const lists = steps.map((step) => takesByStep[step]);
  if (lists.some((list) => !list || list.length === 0)) return [];
  const indices = Array(steps.length).fill(0);
  for (;;) {
    const takes = steps.map((step, s) => takesByStep[step][indices[s]]);
    const order = stepOrder(takes, config.minStepCents);
    const failedChecks = takes.reduce((n, t) => n + (t.checks.passed ? 0 : 1), 0);
    const score =
      takes.reduce((s, t) => s + engineTakeScore(t, config.weights), 0) +
      timbreSpread(takes) * config.weights.timbreDistance;
    combos.push({
      takes: Object.fromEntries(steps.map((step, s) => [step, takes[s].take])),
      files: Object.fromEntries(steps.map((step, s) => [step, takes[s].file])),
      orderOk: order.ok,
      gapsCents: order.gapsCents,
      failedChecks,
      timbreSpread: timbreSpread(takes),
      score,
    });
    let s = steps.length - 1;
    while (s >= 0) {
      indices[s] += 1;
      if (indices[s] < lists[s].length) break;
      indices[s] = 0;
      s -= 1;
    }
    if (s < 0) break;
  }
  return combos.sort(
    (a, b) =>
      Number(!a.orderOk) - Number(!b.orderOk) || a.failedChecks - b.failedChecks || a.score - b.score,
  );
}

/** Runner-up for one step: the best other take of that step by its own score, passing takes first. */
export function runnerUpFor(takes, chosenFile, scoreOf) {
  const others = takes.filter((t) => t.file !== chosenFile);
  if (others.length === 0) return null;
  return [...others].sort(
    (a, b) => Number(!a.checks.passed) - Number(!b.checks.passed) || scoreOf(a) - scoreOf(b),
  )[0];
}

/** Shared loop score: seam, loudness range and ramp. */
export function loopScore(take, weights) {
  const m = take.metrics;
  return m.seam.score * weights.seam + m.rangeDb * weights.rangeDb + m.rampDb * weights.rampDb;
}

/** One-shot score: slow onset, shallow tail and any rise after the peak. */
export function oneShotScore(take, weights) {
  const m = take.metrics;
  return m.onsetSec * weights.onsetSec + m.tailDb * weights.tailDb + m.riseAfterPeakDb * weights.riseDb;
}

/** Sorts takes best first: passing before failing, then by score. */
export function rankTakes(takes, scoreOf) {
  return [...takes].sort((a, b) => Number(!a.checks.passed) - Number(!b.checks.passed) || scoreOf(a) - scoreOf(b));
}
