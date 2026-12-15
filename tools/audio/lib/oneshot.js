import { dbOf, rms } from './levels.js';

/**
 * One-shot shape: how fast the sound starts, how it decays, and whether it rises again after the peak.
 * onsetSec: first moment the short-window level reaches onsetFraction of the peak.
 * tailDb: level of the final tail window relative to the peak.
 * riseAfterPeakDb: largest climb after the peak, from any earlier low point. Clean decays stay near 0.
 */
export function oneShotMetrics(samples, sampleRateHz, options) {
  const { windowSec, onsetFraction, decayWindowSec, tailSec, silenceDb } = options;
  const win = Math.max(1, Math.round(windowSec * sampleRateHz));
  const envelope = [];
  for (let start = 0; start + win <= samples.length; start += win) {
    envelope.push(rms(samples, start, start + win));
  }
  let peakIndex = 0;
  for (let i = 1; i < envelope.length; i++) if (envelope[i] > envelope[peakIndex]) peakIndex = i;
  const peak = envelope[peakIndex] ?? 0;
  // Onset is timed from the first audible frame, so leading silence does not count as attack.
  const silent = 10 ** (silenceDb / 20);
  const firstSound = Math.max(0, envelope.findIndex((value) => value > silent));
  const onsetIndex = envelope.findIndex((value) => value >= peak * onsetFraction);
  const onsetSec = onsetIndex < 0 ? 0 : Math.max(0, (onsetIndex - firstSound) * win) / sampleRateHz;

  const tailStart = Math.max(0, samples.length - Math.round(tailSec * sampleRateHz));
  const tailRms = rms(samples, tailStart, samples.length);
  const tailDb = dbOf(tailRms) - dbOf(peak);

  const decayFrames = Math.max(1, Math.round(decayWindowSec / windowSec));
  let riseAfterPeakDb = 0;
  let lowest = Infinity;
  for (let i = peakIndex; i < envelope.length; i += decayFrames) {
    const db = dbOf(envelope[i]);
    lowest = Math.min(lowest, db);
    riseAfterPeakDb = Math.max(riseAfterPeakDb, db - lowest);
  }
  return { onsetSec, tailDb, riseAfterPeakDb, peakIndex, peakTimeSec: (peakIndex * win) / sampleRateHz };
}
