// All thresholds and weights for the audio take analysis, in one place.
// Units are in the names. Change a value here, then run `node tools/audio/analyse.js`.

export const ANALYSIS = Object.freeze({
  sampleRateHz: 44100,
  // Engine pitch: long window for frequency resolution, short hop for time.
  pitchWindowSamples: 32768,
  pitchHopSamples: 16384,
  pitchMinHz: 20,
  pitchMaxHz: 500,
  /** A frame needs at least this normalised autocorrelation to count as pitched. */
  pitchMinCorrelation: 0.5,
  /** Shortest-lag peak must reach this share of the best peak (picks the fundamental over octaves). */
  pitchOctaveTolerance: 0.9,
  pitchMinRms: 0.01,
  pitchMedianFrames: 3,
  // Spectral shape (centroid, MFCC, seam spectra).
  spectrumWindowSamples: 4096,
  spectrumHopSamples: 2048,
  mfccCount: 13,
  melBands: 26,
  melMinHz: 50,
  // Levels.
  envelopeWindowSec: 0.05,
  envelopeHopSec: 0.025,
  rampSec: 1,
  silenceDb: -50,
  clipLevel: 0.999,
  // Loop seam compares the first and last of this many seconds.
  seamSegmentSec: 0.1,
  seamBands: 32,
  seamMinHz: 40,
  seamMaxHz: 16000,
  // One-shot onset and decay.
  onsetWindowSec: 0.005,
  onsetFraction: 0.1,
  decayWindowSec: 0.02,
  decayTailSec: 0.2,
});

/** Pass/fail limits. A take that breaks one of these is not picked unless nothing else passes. */
export const RULES = Object.freeze({
  maxRampDb: 3,
  maxRangeDb: 8,
  maxDropoutDb: 12,
  maxDriftCents: 100,
  maxStepCents: 60,
  maxLeadingSilenceSec: 0.5,
  maxTrailingSilenceSec: 0.5,
  maxOnsetSec: 0.05,
  maxTailDb: -24,
  maxRiseAfterPeakDb: 3,
});

export const ENGINE_SELECTION = Object.freeze({
  /** Minimum pitch gap between consecutive steps (idle, low, mid, high). One semitone. */
  minStepCents: 100,
  /**
   * Firings per crankshaft revolution, used to turn measured Hz into a reference RPM:
   * RPM = Hz * 60 / firings. Inline-six four-stroke: 3. V8 four-stroke: 4.
   * These are assumptions. Tune by ear in the debug panel.
   */
  firingsPerRevolution: Object.freeze({ r34: 3, g63: 4 }),
  /** Lower total is better. */
  weights: Object.freeze({
    seam: 1,
    driftCents: 0.02,
    rangeDb: 0.5,
    timbreDistance: 10,
  }),
});

export const SHARED_SELECTION = Object.freeze({
  weights: Object.freeze({ seam: 1, rangeDb: 0.5, rampDb: 2 }),
});

export const ONESHOT_SELECTION = Object.freeze({
  weights: Object.freeze({ onsetSec: 20, tailDb: 0.05, riseDb: 0.5 }),
});

export const CARS = Object.freeze(['r34', 'g63']);
export const ENGINE_STEPS = Object.freeze(['idle', 'low', 'mid', 'high']);
