import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCentreline } from '../tools/lib/buildCentreline.js';
import { CENTRELINE_BUILD } from '../tools/lib/centrelineConfig.js';
import { createRoadSpans } from '../tools/lib/roadSpans.js';

const RADIUS = 100;
const HALF_WIDTH = 5;
const SEGMENTS = 720;
const HEIGHT = 7;

/** A flat ring road around the origin. */
function ringTriangles() {
  const at = (angle, r) => [r * Math.sin(angle), HEIGHT, r * Math.cos(angle)];
  return Array.from({ length: SEGMENTS }, (_, i) => {
    const a = (i / SEGMENTS) * 2 * Math.PI;
    const b = ((i + 1) / SEGMENTS) * 2 * Math.PI;
    const inner = RADIUS - HALF_WIDTH;
    const outer = RADIUS + HALF_WIDTH;
    return [
      [at(a, inner), at(a, outer), at(b, outer)],
      [at(a, inner), at(b, outer), at(b, inner)],
    ];
  }).flat();
}

/** Rough waypoints, deliberately 3 m off centre. Increasing angle is a left turn. */
function guide(direction) {
  return Array.from({ length: 12 }, (_, i) => {
    const angle = (direction * i * 2 * Math.PI) / 12;
    return [(RADIUS + 3) * Math.sin(angle), (RADIUS + 3) * Math.cos(angle)];
  });
}

const triangles = ringTriangles();
const build = (direction = 1, start = [0, RADIUS + 2]) =>
  buildCentreline({ triangles, guide: guide(direction), start, config: CENTRELINE_BUILD });

test('finds the middle of the road from off-centre waypoints', () => {
  for (const p of build().samples) assert.ok(Math.abs(Math.hypot(p.x, p.z) - RADIUS) < 0.3, JSON.stringify(p));
});

test('records both half-widths and the surface height', () => {
  for (const p of build().samples) {
    assert.ok(Math.abs(p.leftHalfWidth - HALF_WIDTH) < 0.4, JSON.stringify(p));
    assert.ok(Math.abs(p.rightHalfWidth - HALF_WIDTH) < 0.4, JSON.stringify(p));
    assert.ok(Math.abs(p.y - HEIGHT) < 0.01);
  }
});

test('arc length is evenly spaced, at most 2 m, and the loop closes', () => {
  const { samples, lapLength } = build();
  assert.ok(Math.abs(lapLength - 2 * Math.PI * RADIUS) < 4);
  assert.equal(samples[0].s, 0);
  const step = lapLength / samples.length;
  assert.ok(step <= CENTRELINE_BUILD.sampleSpacingM);
  samples.forEach((p, i) => {
    const q = samples[(i + 1) % samples.length];
    assert.ok(Math.hypot(q.x - p.x, q.z - p.z) <= CENTRELINE_BUILD.sampleSpacingM + 0.05);
    assert.ok(Math.abs(p.s - i * step) < 1e-3);
  });
});

test('s = 0 is abeam the start point', () => {
  const [first] = build(1, [(RADIUS - 2) * Math.sin(1), (RADIUS - 2) * Math.cos(1)]).samples;
  assert.ok(Math.abs(Math.atan2(first.x, first.z) - 1) < 0.02);
});

test('curvature is positive for a left turn and negative for a right turn', () => {
  for (const p of build(1).samples) assert.ok(Math.abs(p.curvature - 1 / RADIUS) < 0.003, String(p.curvature));
  for (const p of build(-1).samples) assert.ok(Math.abs(p.curvature + 1 / RADIUS) < 0.003, String(p.curvature));
});

test('heading follows the direction of travel', () => {
  const { samples } = build();
  samples.forEach((p, i) => {
    const q = samples[(i + 1) % samples.length];
    const dot = Math.sin(p.headingRad) * (q.x - p.x) + Math.cos(p.headingRad) * (q.z - p.z);
    assert.ok(dot > 0.95 * Math.hypot(q.x - p.x, q.z - p.z));
  });
});

test('every sample is on the road', () => {
  const spans = createRoadSpans(triangles, CENTRELINE_BUILD.spans);
  for (const p of build().samples) assert.notEqual(spans.heightAt(p.x, p.z), null);
});

test('a sample that lands in a narrow seam between meshes is moved onto asphalt', () => {
  // Cut 0.35 m cracks across the ring, about every 10 m, by dropping slivers of it.
  const cracked = triangles.flatMap((triangle) => {
    const angles = triangle.map((p) => Math.atan2(p[0], p[2]));
    const index = Math.round((((Math.min(...angles) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)) * SEGMENTS);
    if (index % 12 !== 6) return [triangle];
    const keep = 0.6;
    const mid = triangle.reduce((sum, p) => sum.map((v, k) => v + p[k] / 3), [0, 0, 0]);
    const mean = angles.reduce((a, b) => a + b, 0) / 3;
    const along = [Math.cos(mean), 0, -Math.sin(mean)];
    return [triangle.map((p) => {
      const t = (p[0] - mid[0]) * along[0] + (p[2] - mid[2]) * along[2];
      return [p[0] - (1 - keep) * t * along[0], p[1], p[2] - (1 - keep) * t * along[2]];
    })];
  });
  const spans = createRoadSpans(cracked, CENTRELINE_BUILD.spans);
  const { samples } = buildCentreline({ triangles: cracked, guide: guide(1), start: [0, RADIUS], config: CENTRELINE_BUILD });
  for (const p of samples) assert.notEqual(spans.heightAt(p.x, p.z), null, JSON.stringify(p));
});

test('a side road opening into the lap does not pull the centreline into it', () => {
  // A wedge of asphalt on the outside of the ring, about 70 m long and up to 9 m deep.
  const at = (angle, r) => [r * Math.sin(angle), HEIGHT, r * Math.cos(angle)];
  const outer = RADIUS + HALF_WIDTH;
  const apron = [
    [at(2.7, outer - 0.5), at(3.05, outer + 9), at(3.4, outer - 0.5)],
  ];
  const { samples } = buildCentreline({ triangles: [...triangles, ...apron], guide: guide(1), start: [0, RADIUS], config: CENTRELINE_BUILD });
  for (const p of samples) assert.ok(Math.abs(Math.hypot(p.x, p.z) - RADIUS) < 1.2, JSON.stringify(p));
});
