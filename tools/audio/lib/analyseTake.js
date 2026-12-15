import { ANALYSIS } from '../config.js';
import { trackPitchHz } from './pitch.js';
import { pitchStability } from './pitchStability.js';
import { loudnessStability, peakAndClipping, rmsEnvelopeDb, silenceEdges } from './levels.js';
import { seamMetrics } from './seam.js';
import { oneShotMetrics } from './oneshot.js';
import { meanMfcc } from './timbre.js';
import { magnitudeSpectrum, spectralCentroidHz } from './spectrum.js';

const A = ANALYSIS;

/** Average spectral centroid over frames, in Hz. */
function meanCentroidHz(samples) {
  let sum = 0;
  let frames = 0;
  for (let start = 0; start + A.spectrumWindowSamples <= samples.length; start += A.spectrumHopSamples) {
    const mag = magnitudeSpectrum(samples, start, A.spectrumWindowSamples);
    sum += spectralCentroidHz(mag, A.sampleRateHz, A.spectrumWindowSamples);
    frames += 1;
  }
  return frames ? sum / frames : 0;
}

/** Measures shared by every take. */
function commonMetrics(samples) {
  const envelope = rmsEnvelopeDb(samples, A.sampleRateHz, A.envelopeWindowSec, A.envelopeHopSec);
  const loudness = loudnessStability(envelope, A.silenceDb, A.rampSec, A.envelopeHopSec);
  const levels = peakAndClipping(samples, A.clipLevel);
  const silence = silenceEdges(samples, A.sampleRateHz, A.silenceDb);
  return {
    durationSec: samples.length / A.sampleRateHz,
    ...levels,
    ...loudness,
    leadingSilenceSec: silence.leadingSec,
    trailingSilenceSec: silence.trailingSec,
    centroidHz: meanCentroidHz(samples),
    mfcc: Array.from(meanMfcc(samples, A.sampleRateHz, {
      windowSamples: A.spectrumWindowSamples,
      hopSamples: A.spectrumHopSamples,
      bands: A.melBands,
      count: A.mfccCount,
      minHz: A.melMinHz,
    })),
  };
}

function seamOf(samples) {
  return seamMetrics(samples, A.sampleRateHz, {
    segmentSec: A.seamSegmentSec,
    windowSamples: A.spectrumWindowSamples,
    bands: A.seamBands,
    minHz: A.seamMinHz,
    maxHz: A.seamMaxHz,
  });
}

/** Engine loop: pitch stability, loudness, seam, clipping, silence, timbre. */
export function analyseEngineTake(samples) {
  const track = trackPitchHz(samples, A.sampleRateHz, {
    windowSamples: A.pitchWindowSamples,
    hopSamples: A.pitchHopSamples,
    minRms: A.pitchMinRms,
    minHz: A.pitchMinHz,
    maxHz: A.pitchMaxHz,
    minCorrelation: A.pitchMinCorrelation,
    octaveTolerance: A.pitchOctaveTolerance,
  });
  return {
    kind: 'engine',
    ...commonMetrics(samples),
    pitch: pitchStability(track, A.pitchMedianFrames),
    seam: seamOf(samples),
  };
}

/** Shared loop: loudness, seam, clipping, silence, timbre. */
export function analyseLoopTake(samples) {
  return { kind: 'loop', ...commonMetrics(samples), seam: seamOf(samples) };
}

/** One-shot: onset, decay, clipping, silence, timbre. */
export function analyseOneShotTake(samples) {
  const shape = oneShotMetrics(samples, A.sampleRateHz, {
    windowSec: A.onsetWindowSec,
    onsetFraction: A.onsetFraction,
    decayWindowSec: A.decayWindowSec,
    tailSec: A.decayTailSec,
    silenceDb: A.silenceDb,
  });
  return { kind: 'oneshot', ...commonMetrics(samples), ...shape };
}
