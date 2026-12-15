import { logBandEnergiesDb, magnitudeSpectrum } from './spectrum.js';
import { dbOf, rms } from './levels.js';

/**
 * How audible the loop point is. Compares the last and first seconds of a loop and where it wraps.
 * levelJumpDb: loudness change across the seam (last segment vs first).
 * spectralDiffDb: RMS difference of log band energies across the seam.
 * jumpRatio: the wrap sample step relative to the average sample step (a click detector).
 * score: all three added. Lower is better.
 */
export function seamMetrics(samples, sampleRateHz, options) {
  const { segmentSec, windowSamples, bands, minHz, maxHz } = options;
  const segment = Math.min(windowSamples, Math.floor(samples.length / 2), Math.round(segmentSec * sampleRateHz));
  const size = largestPowerOfTwoAtMost(segment);
  if (size < 64) throw new Error('Take is too short to measure a loop seam');
  const headLevel = dbOf(rms(samples, 0, size));
  const tailLevel = dbOf(rms(samples, samples.length - size, samples.length));
  const headBands = logBandEnergiesDb(magnitudeSpectrum(samples, 0, size), sampleRateHz, size, bands, minHz, maxHz);
  const tailBands = logBandEnergiesDb(
    magnitudeSpectrum(samples, samples.length - size, size),
    sampleRateHz,
    size,
    bands,
    minHz,
    maxHz,
  );
  let squared = 0;
  for (let b = 0; b < bands; b++) squared += (headBands[b] - tailBands[b]) ** 2;
  const levelJumpDb = Math.abs(headLevel - tailLevel);
  const spectralDiffDb = Math.sqrt(squared / bands);
  const wrapStep = Math.abs(samples[samples.length - 1] - samples[0]);
  let stepSum = 0;
  for (let i = 1; i < samples.length; i++) stepSum += Math.abs(samples[i] - samples[i - 1]);
  const meanStep = stepSum / Math.max(1, samples.length - 1);
  const jumpRatio = wrapStep / (meanStep + 1e-9);
  return {
    levelJumpDb,
    spectralDiffDb,
    jumpRatio,
    segmentSamples: size,
    score: levelJumpDb + spectralDiffDb + jumpRatio,
  };
}

function largestPowerOfTwoAtMost(n) {
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}
