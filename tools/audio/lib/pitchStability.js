import { centsBetween } from './pitch.js';

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
}

/** Running median over `frames` values, to remove single-frame octave or jitter errors. */
export function medianFilter(values, frames) {
  const half = Math.floor(frames / 2);
  return values.map((_, i) => median(values.slice(Math.max(0, i - half), Math.min(values.length, i + half + 1))));
}

/**
 * Engine pitch stability from a tracked pitch series.
 * referenceHz: median pitch, the reference for all cents values.
 * driftCents: spread of the pitch over the take (5th to 95th percentile of cents from reference).
 * maxStepCents: largest change between neighbouring frames, which shows a gear change or a sudden rev.
 * slopeCentsPerSec: linear trend, so a steady rev up or down shows up even when it is small per frame.
 */
export function pitchStability(track, medianFrames) {
  if (track.length < 2) return { referenceHz: track[0]?.hz ?? 0, driftCents: 0, maxStepCents: 0, slopeCentsPerSec: 0, frames: track.length };
  const smoothed = medianFilter(
    track.map((f) => f.hz),
    medianFrames,
  );
  const referenceHz = median(smoothed);
  const cents = smoothed.map((hz) => centsBetween(referenceHz, hz));
  let maxStep = 0;
  for (let i = 1; i < cents.length; i++) maxStep = Math.max(maxStep, Math.abs(cents[i] - cents[i - 1]));
  const times = track.map((f) => f.timeSec);
  const n = cents.length;
  const meanT = times.reduce((s, t) => s + t, 0) / n;
  const meanC = cents.reduce((s, c) => s + c, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (times[i] - meanT) * (cents[i] - meanC);
    den += (times[i] - meanT) ** 2;
  }
  return {
    referenceHz,
    driftCents: percentile(cents, 0.95) - percentile(cents, 0.05),
    maxStepCents: maxStep,
    slopeCentsPerSec: den > 0 ? num / den : 0,
    frames: n,
  };
}
