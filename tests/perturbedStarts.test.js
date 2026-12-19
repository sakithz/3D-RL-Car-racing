import assert from 'node:assert/strict';
import test from 'node:test';
import { PERTURBED_START_CONFIG, perturbedStarts } from '../tools/lib/perturbedStarts.js';

const halfWidthsAt = () => ({ left: 8, right: 6 });
const segment = { fromS: 2000, toS: 2600 };
const make = (count = 50, seed = 20261219) => perturbedStarts({ segment, count, seed, halfWidthsAt });

test('the same seed gives the same 50 starts, and another seed gives different ones', () => {
  assert.deepEqual(make(), make());
  assert.notDeepEqual(make(), make(50, 1));
});

test('every start is at the segment entrance with the perturbation ranges', () => {
  const starts = make();
  assert.equal(starts.length, 50);
  const headingLimit = PERTURBED_START_CONFIG.headingOffsetDeg * Math.PI / 180;
  for (const p of starts) {
    assert.equal(p.startS, segment.fromS);
    assert.ok(p.lateralOffset <= PERTURBED_START_CONFIG.lateralFractionOfHalfWidth * 8 + 1e-12);
    assert.ok(p.lateralOffset >= -PERTURBED_START_CONFIG.lateralFractionOfHalfWidth * 6 - 1e-12);
    assert.ok(Math.abs(p.headingOffset) <= headingLimit + 1e-12);
    assert.ok(p.speed >= 10 && p.speed <= 25);
  }
  assert.ok(starts.some((p) => p.lateralOffset < 0) && starts.some((p) => p.lateralOffset > 0), 'both sides are drawn');
});

test('a count below one is rejected', () => {
  assert.throws(() => make(0), RangeError);
});
