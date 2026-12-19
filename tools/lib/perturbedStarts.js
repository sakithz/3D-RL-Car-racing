/**
 * Robustness starts for evaluation: the segment's entrance with its lateral offset, heading offset and
 * speed perturbed from a fixed seed. Draws come from the training sampler's generator (createRandom in
 * src/rl/startSampler.js) and use the same offset rules as training's 'segment' mode.
 *
 * Used by python/evaluate.py --perturbed. The output is one reset-options object per episode.
 */
import { createRandom } from '../../src/rl/startSampler.js';

export const PERTURBED_START_CONFIG = Object.freeze({
  /** Lateral offset, as a fraction of the road half-width on the drawn side (the same as training's 0.3). */
  lateralFractionOfHalfWidth: 0.3,
  /** Heading offset either way, degrees. */
  headingOffsetDeg: 3,
  /** Start speed range, m/s. */
  speedMinMps: 10,
  speedMaxMps: 25,
});

const between = (random, low, high) => low + (high - low) * random();

/**
 * @param {object} args
 * @param {{ fromS: number }} args.segment the segment whose entrance each start is placed at
 * @param {number} args.count number of starts
 * @param {number} args.seed seed of the draws
 * @param {(s: number) => { left: number, right: number }} args.halfWidthsAt road half-widths, m
 * @param {typeof PERTURBED_START_CONFIG} [args.config]
 */
export function perturbedStarts({ segment, count, seed, halfWidthsAt, config = PERTURBED_START_CONFIG }) {
  if (!Number.isInteger(count) || count < 1) throw new RangeError(`count must be a positive integer, got ${count}`);
  const random = createRandom(seed);
  const startS = segment.fromS;
  const widths = halfWidthsAt(startS);
  const starts = [];
  for (let i = 0; i < count; i += 1) {
    const side = between(random, -1, 1);
    const halfWidth = side >= 0 ? widths.left : widths.right;
    starts.push({
      startS,
      lateralOffset: side * config.lateralFractionOfHalfWidth * halfWidth,
      headingOffset: between(random, -config.headingOffsetDeg, config.headingOffsetDeg) * Math.PI / 180,
      speed: between(random, config.speedMinMps, config.speedMaxMps),
    });
  }
  return starts;
}
