import { fftInPlace, isPowerOfTwo } from './fft.js';

const windowCache = new Map();

export function hann(size) {
  if (!windowCache.has(size)) {
    const w = new Float64Array(size);
    for (let i = 0; i < size; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
    windowCache.set(size, w);
  }
  return windowCache.get(size);
}

// Magnitude spectrum (bins 0..size/2) of `size` samples starting at `start`.
// Samples past the end are treated as zero.
export function magnitudeSpectrum(samples, start, size) {
  if (!isPowerOfTwo(size)) throw new Error(`FFT size must be a power of two, got ${size}`);
  const win = hann(size);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const idx = start + i;
    re[i] = idx < samples.length ? samples[idx] * win[i] : 0;
  }
  fftInPlace(re, im);
  const half = size / 2;
  const mag = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) mag[k] = Math.hypot(re[k], im[k]);
  return mag;
}

export function binToHz(bin, sampleRateHz, size) {
  return (bin * sampleRateHz) / size;
}

// Spectral centroid in Hz: magnitude-weighted mean frequency.
export function spectralCentroidHz(mag, sampleRateHz, size) {
  let weighted = 0;
  let total = 0;
  for (let k = 1; k < mag.length; k++) {
    weighted += binToHz(k, sampleRateHz, size) * mag[k];
    total += mag[k];
  }
  return total > 0 ? weighted / total : 0;
}

// Log energy in dB for `bands` equal-width bands between minHz and maxHz,
// measured on the magnitude spectrum. Used for seam spectral comparison.
export function logBandEnergiesDb(mag, sampleRateHz, size, bands, minHz, maxHz) {
  const out = new Float64Array(bands);
  const counts = new Float64Array(bands);
  const span = Math.log(maxHz / minHz);
  for (let k = 1; k < mag.length; k++) {
    const hz = binToHz(k, sampleRateHz, size);
    if (hz < minHz || hz >= maxHz) continue;
    const band = Math.min(bands - 1, Math.floor((Math.log(hz / minHz) / span) * bands));
    out[band] += mag[k] * mag[k];
    counts[band] += 1;
  }
  for (let b = 0; b < bands; b++) {
    const power = counts[b] > 0 ? out[b] / counts[b] : 0;
    out[b] = 10 * Math.log10(power + 1e-12);
  }
  return out;
}
