/**
 * Where each training episode starts. The sampler draws the reset options (startS, lateralOffset,
 * headingOffset, speed) from a seeded generator, so the same seed gives the same starts.
 *
 * Modes:
 *   'random'   startS anywhere on the lap, with a chance of the real start line instead.
 *   'segment'  startS inside [fromS, toS] with its own start speed range. The start also carries
 *              `segmentEndS`, the toS of the segment it was drawn from, so that in a mixture each
 *              episode ends at the end of its own segment (an episode reaching it ends as `segmentDone`).
 *   'fixed'    always the real start line, standing: no randomness. Used for evaluation.
 */
import { RESET_DEFAULTS } from './defaults.js';

/** Every number the start sampler uses, with units. */
export const START_SAMPLER_CONFIG = Object.freeze({
  /** 'random', 'segment' or 'fixed'. */
  mode: 'random',
  /** Chance that a 'random' episode starts on the real start line, standing, from 0 to 1. */
  lineProbability: 0.2,
  /** Largest sideways offset from the centreline, as a fraction of the road half-width on that side. */
  lateralFractionOfHalfWidth: 0.3,
  /** Largest heading offset either way, degrees. */
  headingOffsetDeg: 5,
  /** Start speed range of 'random' starts, m/s. */
  speedMinMps: 0,
  speedMaxMps: 25,
  /** The 'segment' mode: a key of TRAINING_SEGMENTS (src/rl/trainingSegment.js) to use instead of `segment`. */
  segmentName: null,
  /** The 'segment' mode: lap distance range, m (from the start line), and its start speed range, m/s. */
  segment: Object.freeze({ fromS: null, toS: null, speedMinMps: 15, speedMaxMps: 25 }),
  /**
   * The 'segment' mode, optional: several segments sampled by weight. Each entry has fromS, toS,
   * speedMinMps, speedMaxMps and a positive weight; the chance of an entry is its weight over the sum.
   * Null uses `segment` alone. The worker resolves segmentName entries (src/rl/workerConfig.js).
   */
  mixture: null,
});

/** The modes the sampler knows. */
export const START_MODES = Object.freeze(['random', 'segment', 'fixed']);

/** Radians per degree. */
const RADIANS_PER_DEGREE = Math.PI / 180;

/** The values of a real start: on the line, centred, facing along the track, standing. */
const LINE_START = Object.freeze({
  startS: RESET_DEFAULTS.startS,
  lateralOffset: RESET_DEFAULTS.lateralOffset,
  headingOffset: RESET_DEFAULTS.headingOffset,
  speed: RESET_DEFAULTS.speed,
});

/** mulberry32: a small seeded generator returning numbers in [0, 1). */
export function createRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (random, low, high) => low + (high - low) * random();

/** The entry whose share of the total weight contains one draw. */
function pickByWeight(random, entries) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let draw = random() * total;
  for (const entry of entries) {
    draw -= entry.weight;
    if (draw < 0) return entry;
  }
  return entries[entries.length - 1];
}

/**
 * @param {object} deps
 * @param {typeof START_SAMPLER_CONFIG} deps.config
 * @param {number} deps.lapLength lap length, m
 * @param {(s: number) => { left: number, right: number }} deps.halfWidthsAt road half-widths, m
 * @returns {{ seed: (seed: number) => void, next: () => { startS: number, lateralOffset: number, headingOffset: number, speed: number, segmentEndS?: number } }}
 */
export function createStartSampler({ config = START_SAMPLER_CONFIG, lapLength, halfWidthsAt }) {
  const { mode, segment } = config;
  if (!START_MODES.includes(mode)) {
    throw new RangeError(`Unknown start mode "${mode}"; use ${START_MODES.join(', ')}`);
  }
  if (mode === 'segment') {
    for (const range of config.mixture ?? [segment]) {
      const { fromS, toS } = range;
      if (!Number.isFinite(fromS) || !Number.isFinite(toS) || fromS < 0 || toS > lapLength || fromS >= toS) {
        throw new RangeError(`The segment needs 0 <= fromS < toS <= ${lapLength}, got ${fromS} and ${toS}`);
      }
      if (config.mixture && !(Number.isFinite(range.weight) && range.weight > 0)) {
        throw new RangeError(`A mixture segment needs a positive weight, got ${range.weight}`);
      }
    }
  }
  let random = createRandom(0);

  /** Draws a sideways offset and heading offset for a start at startS. */
  function pose(startS) {
    const widths = halfWidthsAt(startS);
    const side = between(random, -1, 1);
    const halfWidth = side >= 0 ? widths.left : widths.right;
    return {
      lateralOffset: side * config.lateralFractionOfHalfWidth * halfWidth,
      headingOffset: between(random, -config.headingOffsetDeg, config.headingOffsetDeg) * RADIANS_PER_DEGREE,
    };
  }

  function next() {
    if (mode === 'fixed') return { ...LINE_START };
    if (mode === 'segment') {
      const range = config.mixture ? pickByWeight(random, config.mixture) : segment;
      // Entrance-only training keeps pose perturbations and the same segment finish.
      const startS = range.entranceOnly ? range.fromS : between(random, range.fromS, range.toS);
      return { startS, ...pose(startS), speed: between(random, range.speedMinMps, range.speedMaxMps), segmentEndS: range.toS };
    }
    if (random() < config.lineProbability) return { ...LINE_START };
    const startS = between(random, 0, lapLength);
    return { startS, ...pose(startS), speed: between(random, config.speedMinMps, config.speedMaxMps) };
  }

  return Object.freeze({
    seed(seed) {
      random = createRandom(seed);
    },
    next,
  });
}
