import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoadSpans } from '../tools/lib/roadSpans.js';

const options = { cellSizeM: 5, seamToleranceM: 0.05, maxReachM: 40 };
/** Two triangles covering x0..x1 by z0..z1 at height y. */
function slab(x0, x1, z0, z1, y = 0) {
  return [
    [[x0, y, z0], [x1, y, z0], [x1, y, z1]],
    [[x0, y, z0], [x1, y, z1], [x0, y, z1]],
  ];
}
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('measures the distance to each edge along a direction', () => {
  const spans = createRoadSpans(slab(-3, 7, -50, 50), options);
  const span = spans.spanAt(0, 0, 1, 0);
  near(span.forward, 7);
  near(span.backward, 3);
});

test('adjoining triangles from different meshes count as one road', () => {
  const spans = createRoadSpans([...slab(-4, 0, -9, 9), ...slab(0.02, 6, -9, 9)], options);
  near(spans.spanAt(-1, 0, 1, 0).forward, 7);
});

test('a real gap ends the span', () => {
  const spans = createRoadSpans([...slab(-4, 2, -9, 9), ...slab(3, 9, -9, 9)], options);
  near(spans.spanAt(0, 0, 1, 0).forward, 2);
});

test('returns null when the point is not on the road', () => {
  assert.equal(createRoadSpans(slab(0, 4, 0, 4), options).spanAt(20, 20, 1, 0), null);
});

test('works on a diagonal that crosses several grid cells', () => {
  const spans = createRoadSpans(slab(-12, 12, -12, 12), options);
  const d = Math.SQRT1_2;
  near(spans.spanAt(0, 0, d, d).forward, 12 * Math.SQRT2);
});

test('reports the height of the road surface', () => {
  const spans = createRoadSpans(slab(0, 4, 0, 4, 12.5), options);
  near(spans.heightAt(2, 1), 12.5);
  assert.equal(spans.heightAt(9, 9), null);
});

test('a barrier standing on the road ends the span', () => {
  const rail = [[[4, -9], [4, 9]]];
  const spans = createRoadSpans(slab(-6, 10, -50, 50), options, rail);
  near(spans.spanAt(0, 0, 1, 0).forward, 4);
  near(spans.spanAt(0, 0, 1, 0).backward, 6);
  near(spans.spanAt(7, 0, 1, 0).backward, 3);
  near(spans.spanAt(0, 20, 1, 0).forward, 10);
});
