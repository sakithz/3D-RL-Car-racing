import { magnitudeSpectrum } from './spectrum.js';

const hzToMel = (hz) => 2595 * Math.log10(1 + hz / 700);
const melToHz = (mel) => 700 * (10 ** (mel / 2595) - 1);

// Triangular mel filterbank over `size/2+1` magnitude bins.
export function melFilterbank(bands, size, sampleRateHz, minHz) {
  const maxHz = sampleRateHz / 2;
  const melMin = hzToMel(minHz);
  const melMax = hzToMel(maxHz);
  const edgesHz = [];
  for (let i = 0; i <= bands + 1; i++) edgesHz.push(melToHz(melMin + ((melMax - melMin) * i) / (bands + 1)));
  const bins = size / 2 + 1;
  const filters = [];
  for (let m = 1; m <= bands; m++) {
    const weights = new Float64Array(bins);
    const lo = edgesHz[m - 1];
    const mid = edgesHz[m];
    const hi = edgesHz[m + 1];
    for (let k = 0; k < bins; k++) {
      const hz = (k * sampleRateHz) / size;
      if (hz >= lo && hz <= mid) weights[k] = (hz - lo) / (mid - lo);
      else if (hz > mid && hz <= hi) weights[k] = (hi - hz) / (hi - mid);
    }
    filters.push(weights);
  }
  return filters;
}

// DCT-II of log mel energies, keeping `count` coefficients.
function mfccFromMelEnergies(melEnergies, count) {
  const n = melEnergies.length;
  const logs = melEnergies.map((e) => Math.log(e + 1e-10));
  const out = new Float64Array(count);
  for (let c = 0; c < count; c++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += logs[i] * Math.cos((Math.PI * c * (i + 0.5)) / n);
    out[c] = s;
  }
  return out;
}

// Mean MFCC vector over frames of the signal.
export function meanMfcc(samples, sampleRateHz, options) {
  const { windowSamples, hopSamples, bands, count, minHz } = options;
  const filters = melFilterbank(bands, windowSamples, sampleRateHz, minHz);
  const sum = new Float64Array(count);
  let frames = 0;
  for (let start = 0; start + windowSamples <= samples.length; start += hopSamples) {
    const mag = magnitudeSpectrum(samples, start, windowSamples);
    const energies = filters.map((w) => {
      let e = 0;
      for (let k = 0; k < w.length; k++) e += w[k] * mag[k] * mag[k];
      return e;
    });
    const coeffs = mfccFromMelEnergies(energies, count);
    for (let c = 0; c < count; c++) sum[c] += coeffs[c];
    frames += 1;
  }
  if (frames === 0) return sum;
  return sum.map((v) => v / frames);
}

export function euclidean(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}
