export const dbOf = (amplitude) => 20 * Math.log10(amplitude + 1e-12);

const mean = (values) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[index];
}

/** RMS envelope in dB, one value per hop. */
export function rmsEnvelopeDb(samples, sampleRateHz, windowSec, hopSec) {
  const win = Math.max(1, Math.round(windowSec * sampleRateHz));
  const hop = Math.max(1, Math.round(hopSec * sampleRateHz));
  const out = [];
  for (let start = 0; start + win <= samples.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + win; i++) sum += samples[i] * samples[i];
    out.push({ timeSec: start / sampleRateHz, db: dbOf(Math.sqrt(sum / win)) });
  }
  return out;
}

/**
 * Loudness stability over the non-silent part of an envelope.
 * rampDb: change between the first and last `rampSec` of active audio.
 * rangeDb: spread between the 5th and 95th percentile.
 * dropoutDb: deepest dip below the median level.
 */
export function loudnessStability(envelope, silenceDb, rampSec, hopSec) {
  const active = envelope.filter((frame) => frame.db > silenceDb);
  if (active.length === 0) return { rampDb: 0, rangeDb: 0, dropoutDb: 0, activeFrames: 0 };
  const dbs = active.map((frame) => frame.db);
  const sorted = [...dbs].sort((a, b) => a - b);
  const rampFrames = Math.max(1, Math.round(rampSec / hopSec));
  const head = mean(dbs.slice(0, rampFrames));
  const tail = mean(dbs.slice(-rampFrames));
  const median = percentile(sorted, 0.5);
  return {
    rampDb: Math.abs(tail - head),
    rangeDb: percentile(sorted, 0.95) - percentile(sorted, 0.05),
    dropoutDb: Math.max(0, median - sorted[0]),
    activeFrames: active.length,
  };
}

/** Peak level and count of samples at or above the clip level. */
export function peakAndClipping(samples, clipLevel) {
  let peak = 0;
  let clipped = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
    if (a >= clipLevel) clipped += 1;
  }
  return { peak, peakDb: dbOf(peak), clippedSamples: clipped };
}

/** Seconds of near-silence before the first and after the last sound above the threshold. */
export function silenceEdges(samples, sampleRateHz, thresholdDb) {
  const threshold = 10 ** (thresholdDb / 20);
  let first = -1;
  let last = -1;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) > threshold) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return { leadingSec: samples.length / sampleRateHz, trailingSec: samples.length / sampleRateHz };
  return {
    leadingSec: first / sampleRateHz,
    trailingSec: (samples.length - 1 - last) / sampleRateHz,
  };
}

export function rms(samples, start = 0, end = samples.length) {
  let sum = 0;
  for (let i = start; i < end; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, end - start));
}
