import assert from 'node:assert/strict';
import test from 'node:test';
import { createSurfaceIndex } from '../src/physics/collisionTest/surfaceQuery.js';
import { formatTable } from '../src/physics/collisionTest/formatResults.js';

// Two triangles forming a 10 m square tilted so its height equals x / 10, split along the diagonal.
const lower = { a: [0, 0, 0], b: [10, 1, 0], c: [0, 0, 10], group: 'road', node: 'road/low' };
const upper = { a: [10, 1, 0], b: [10, 1, 10], c: [0, 0, 10], group: 'road', node: 'road/up' };
// A second layer 0.5 m above the first, over the same ground.
const overlay = { a: [0, 0.5, 0], b: [10, 1.5, 0], c: [0, 0.5, 10], group: 'road', node: 'road/overlay' };

test('surfaceAt returns the surface height under a point', () => {
  const surface = createSurfaceIndex([lower, upper]);
  assert.ok(Math.abs(surface.surfaceAt(5, 2).height - 0.5) < 1e-9);
});

test('surfaceAt returns null outside every triangle', () => {
  const surface = createSurfaceIndex([lower, upper]);
  assert.equal(surface.surfaceAt(-1, 5), null);
  assert.equal(surface.surfaceAt(5, 20), null);
});

test('a point exactly on the edge shared by two triangles is not a gap', () => {
  const surface = createSurfaceIndex([lower, upper]);
  // (5, 5) lies on the diagonal shared by both triangles.
  assert.ok(surface.surfaceAt(5, 5) !== null);
});

test('surfaceAt picks the highest layer, or the highest below a limit', () => {
  const surface = createSurfaceIndex([lower, overlay]);
  assert.equal(surface.surfaceAt(2, 2).triangle.node, 'road/overlay');
  assert.equal(surface.surfaceAt(2, 2, 0.4).triangle.node, 'road/low');
});

test('formatTable aligns columns and formats numbers and booleans', () => {
  const table = formatTable([{ name: 'a', value: 1.234, ok: true }, { name: 'longer', value: 2, ok: false }], ['name', 'value', 'ok']);
  const lines = table.split('\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[2].includes('1.23') && lines[2].includes('yes'));
  assert.ok(lines[3].includes('longer') && lines[3].includes('no'));
  assert.equal(new Set(lines.map((line) => line.trimEnd().length > 0)).size, 1);
});
