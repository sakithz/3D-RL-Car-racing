import assert from 'node:assert/strict';
import test from 'node:test';
import { RESET_DEFAULTS } from '../src/rl/defaults.js';
import { START_SAMPLER_CONFIG, createStartSampler } from '../src/rl/startSampler.js';

const LAP_LENGTH_M = 6000;
const HALF_WIDTH_LEFT_M = 8;
const HALF_WIDTH_RIGHT_M = 6;
const DRAWS = 4000;
const halfWidthsAt = () => ({ left: HALF_WIDTH_LEFT_M, right: HALF_WIDTH_RIGHT_M });
const sampler = (config = {}) => createStartSampler({ config: { ...START_SAMPLER_CONFIG, ...config }, lapLength: LAP_LENGTH_M, halfWidthsAt });
const draws = (s, n = DRAWS) => Array.from({ length: n }, () => s.next());

test('the same seed gives the same starts and another seed gives different ones', () => {
  const a = sampler(); a.seed(7);
  const b = sampler(); b.seed(7);
  const c = sampler(); c.seed(8);
  assert.deepEqual(draws(a, 50), draws(b, 50));
  assert.notDeepEqual(draws(a, 50), draws(c, 50));
});

test('random starts stay inside the configured ranges and about 20% are the real start line', () => {
  const s = sampler(); s.seed(1);
  const starts = draws(s);
  const line = starts.filter((p) => p.startS === 0 && p.speed === 0 && p.lateralOffset === 0 && p.headingOffset === 0);
  const share = line.length / DRAWS;
  assert.ok(Math.abs(share - START_SAMPLER_CONFIG.lineProbability) < 0.03, `line share ${share}`);
  const limitHeading = START_SAMPLER_CONFIG.headingOffsetDeg * Math.PI / 180;
  for (const p of starts) {
    assert.ok(p.startS >= 0 && p.startS < LAP_LENGTH_M);
    assert.ok(p.speed >= START_SAMPLER_CONFIG.speedMinMps && p.speed <= START_SAMPLER_CONFIG.speedMaxMps);
    assert.ok(Math.abs(p.headingOffset) <= limitHeading);
    assert.ok(p.lateralOffset <= START_SAMPLER_CONFIG.lateralFractionOfHalfWidth * HALF_WIDTH_LEFT_M);
    assert.ok(p.lateralOffset >= -START_SAMPLER_CONFIG.lateralFractionOfHalfWidth * HALF_WIDTH_RIGHT_M);
  }
  const others = starts.filter((p) => !line.includes(p));
  assert.ok(Math.max(...others.map((p) => p.startS)) > 0.9 * LAP_LENGTH_M, 'starts cover the whole lap');
  assert.ok(Math.min(...others.map((p) => p.startS)) < 0.1 * LAP_LENGTH_M);
});

test('fixed mode is always the real start line, standing, whatever the seed', () => {
  const s = sampler({ mode: 'fixed' }); s.seed(99);
  for (const p of draws(s, 20)) assert.deepEqual(p, { ...RESET_DEFAULTS });
});

test('segment mode draws startS and speed from its own ranges', () => {
  const segment = { fromS: 1000, toS: 1500, speedMinMps: 15, speedMaxMps: 25 };
  const s = sampler({ mode: 'segment', segment }); s.seed(3);
  for (const p of draws(s, 500)) {
    assert.ok(p.startS >= segment.fromS && p.startS <= segment.toS);
    assert.ok(p.speed >= segment.speedMinMps && p.speed <= segment.speedMaxMps);
  }
});

test('a segment without bounds, and an unknown mode, are rejected', () => {
  assert.throws(() => sampler({ mode: 'segment' }), RangeError);
  assert.throws(() => sampler({ mode: 'sideways' }), RangeError);
});

test('a mixture samples each segment in proportion to its weight and stays in its own range', () => {
  const near = { fromS: 1000, toS: 1100, speedMinMps: 15, speedMaxMps: 25, weight: 0.3 };
  const far = { fromS: 2000, toS: 2600, speedMinMps: 10, speedMaxMps: 20, weight: 0.7 };
  const s = sampler({ mode: 'segment', segment: near, mixture: [near, far] }); s.seed(5);
  const starts = draws(s, 4000);
  const inNear = starts.filter((p) => p.startS <= near.toS);
  assert.ok(Math.abs(inNear.length / starts.length - 0.3) < 0.03, `near share ${inNear.length / starts.length}`);
  for (const p of starts) {
    const range = p.startS <= near.toS ? near : far;
    assert.ok(p.startS >= range.fromS && p.startS <= range.toS);
    assert.ok(p.speed >= range.speedMinMps && p.speed <= range.speedMaxMps);
  }
});

test('a mixture entry needs a positive weight and bounds', () => {
  const good = { fromS: 1000, toS: 1500, speedMinMps: 15, speedMaxMps: 25, weight: 1 };
  assert.throws(() => sampler({ mode: 'segment', segment: good, mixture: [{ ...good, weight: 0 }] }), RangeError);
  assert.throws(() => sampler({ mode: 'segment', segment: good, mixture: [{ ...good, toS: 900 }] }), RangeError);
});

test('every segment start carries the end of the segment it was drawn from', () => {
  const near = { fromS: 1000, toS: 1100, speedMinMps: 15, speedMaxMps: 25, weight: 0.5 };
  const far = { fromS: 2000, toS: 2600, speedMinMps: 10, speedMaxMps: 20, weight: 0.5 };
  const mixed = sampler({ mode: 'segment', segment: near, mixture: [near, far] }); mixed.seed(3);
  for (const p of draws(mixed, 200)) assert.equal(p.segmentEndS, p.startS <= near.toS ? near.toS : far.toS);
  const single = sampler({ mode: 'segment', segment: far }); single.seed(3);
  for (const p of draws(single, 20)) assert.equal(p.segmentEndS, far.toS);
  const random = sampler(); random.seed(3);
  for (const p of draws(random, 20)) assert.equal(p.segmentEndS, undefined);
});

test('standing segment starts vary pose while preserving the start and finish lines', () => {
  const segment = { fromS: 0, toS: LAP_LENGTH_M, speedMinMps: 0, speedMaxMps: 0, entranceOnly: true };
  const starts = draws(sampler({ mode: 'segment', segment }));
  assert.ok(starts.every(s => s.startS === 0 && s.speed === 0 && s.segmentEndS === LAP_LENGTH_M));
  assert.notEqual(starts[0].headingOffset, starts[1].headingOffset);
  assert.notEqual(starts[0].lateralOffset, starts[1].lateralOffset);
});
