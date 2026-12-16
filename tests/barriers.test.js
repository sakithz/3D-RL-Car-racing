import assert from 'node:assert/strict';
import test from 'node:test';
import { barrierSegments } from '../tools/lib/barriers.js';

/** A vertical wall panel along x = 3, from z = 0 to 10, between the given heights. */
function panel(bottom, top) {
  return [
    [[3, bottom, 0], [3, bottom, 10], [3, top, 10]],
    [[3, bottom, 0], [3, top, 10], [3, top, 0]],
  ];
}
const options = { sliceHeightM: 0.5, roadSearchM: 3 };
const flatRoadAt = (y) => () => y;

test('slices a wall that stands on the road into plan segments', () => {
  const segments = barrierSegments(panel(20, 21), flatRoadAt(20), options);
  assert.equal(segments.length, 2);
  for (const [a, b] of segments) assert.ok(Math.abs(a[0] - 3) < 1e-9 && Math.abs(b[0] - 3) < 1e-9);
});

test('ignores a wall that is entirely above or below car height', () => {
  assert.deepEqual(barrierSegments(panel(25, 26), flatRoadAt(20), options), []);
  assert.deepEqual(barrierSegments(panel(10, 11), flatRoadAt(20), options), []);
});

test('ignores a wall with no road near it', () => {
  assert.deepEqual(barrierSegments(panel(20, 21), () => null, options), []);
});
