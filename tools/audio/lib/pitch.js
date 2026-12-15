import { fftInPlace, isPowerOfTwo } from './fft.js';

/**
 * Period of one frame by autocorrelation (computed with an FFT). Returns Hz, or 0 when the frame
 * has no clear period.
 *
 * Octave errors are the usual failure: a period of 2T also correlates well. To prefer the
 * fundamental, the shortest lag that reaches `octaveTolerance` of the best peak is chosen.
 */
export function periodicityHz(samples, start, size, sampleRateHz, options) {
  const { minHz, maxHz, minCorrelation, octaveTolerance } = options;
  if (!isPowerOfTwo(size)) throw new Error(`Frame size must be a power of two, got ${size}`);
  const n = size * 2;
  let mean = 0;
  for (let i = 0; i < size; i++) mean += samples[start + i] ?? 0;
  mean /= size;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < size; i++) re[i] = (samples[start + i] ?? 0) - mean;
  fftInPlace(re, im);
  for (let i = 0; i < n; i++) {
    re[i] = re[i] * re[i] + im[i] * im[i];
    im[i] = 0;
  }
  // The FFT of a real, symmetric power spectrum is the autocorrelation (up to scale).
  fftInPlace(re, im);
  const r0 = re[0];
  if (!(r0 > 0)) return 0;

  const minLag = Math.max(2, Math.floor(sampleRateHz / maxHz));
  const maxLag = Math.min(size - 2, Math.ceil(sampleRateHz / minHz));
  const value = (k) => (re[k] / r0) * (size / (size - k));
  let best = 0;
  for (let k = minLag; k <= maxLag; k++) best = Math.max(best, value(k));
  if (best < minCorrelation) return 0;

  let lag = -1;
  for (let k = minLag + 1; k < maxLag; k++) {
    const v = value(k);
    if (v >= octaveTolerance * best && v >= value(k - 1) && v >= value(k + 1)) {
      lag = k;
      break;
    }
  }
  if (lag < 0) return 0;
  const a = value(lag - 1);
  const b = value(lag);
  const c = value(lag + 1);
  const denom = a - 2 * b + c;
  const delta = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  return sampleRateHz / (lag + delta);
}

export function centsBetween(hzA, hzB) {
  return 1200 * Math.log2(hzB / hzA);
}

/**
 * Track the period over time. Frames whose RMS is below `minRms` are skipped (silence has no pitch).
 * @returns {{ timeSec: number, hz: number }[]}
 */
export function trackPitchHz(samples, sampleRateHz, options) {
  const { windowSamples, hopSamples, minRms } = options;
  const track = [];
  for (let start = 0; start + windowSamples <= samples.length; start += hopSamples) {
    let sum = 0;
    for (let i = start; i < start + windowSamples; i++) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / windowSamples);
    if (rms < minRms) continue;
    const hz = periodicityHz(samples, start, windowSamples, sampleRateHz, options);
    if (hz > 0) track.push({ timeSec: start / sampleRateHz, hz });
  }
  return track;
}
