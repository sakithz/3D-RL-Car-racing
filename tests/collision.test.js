import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { formatTable } from '../src/physics/collisionTest/formatResults.js';
import { runCollisionTests } from '../src/physics/collisionTest/runCollisionTests.js';
import { collectTriangles, createSurfaceIndex } from '../src/physics/collisionTest/surfaceQuery.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const MIN_DROP_POINTS = 20;
const REQUIRED_POINTS = ['start line', 'hairpin spur', 'pit lane', 'steepest lap grade'];

await R.init();
const scene = await loadCollisionScene();
const results = runCollisionTests(R, scene);
const surface = createSurfaceIndex(collectTriangles(scene));

test('there are enough drop points, including the named places', () => {
  assert.ok(results.points.length >= MIN_DROP_POINTS, `only ${results.points.length} points`);
  for (const required of REQUIRED_POINTS) {
    assert.ok(results.points.some(({ name }) => name.startsWith(required)), `missing drop point: ${required}`);
  }
});

test('every drop point is on the road', () => {
  const off = results.points.filter(({ x, z }) => surface.surfaceAt(x, z) === null).map(({ name }) => name);
  assert.deepEqual(off, []);
});

test('every ball and box lands on the road, rests there and does not fall through', (t) => {
  t.diagnostic(`\n${formatTable(results.drops, ['point', 'group', 'shape', 'reason', 'drift', 'finalSpeed', 'finalClearance', 'lowestClearance'])}`);
  const failures = results.drops.filter((row) => !row.pass).map((row) => `${row.point} ${row.shape}: ${row.reason}`);
  assert.deepEqual(failures, []);
});

test('a fast box does not tunnel through the road in any configuration', (t) => {
  for (const { configuration, rows } of results.fast) {
    t.diagnostic(`\n${configuration.name}\n${formatTable(rows, ['join', 'x', 'z', 'outcome', 'lowestClearance', 'slowestSpeed'])}`);
  }
  for (const { configuration, tunnelled } of results.fast) {
    assert.equal(tunnelled, 0, `${configuration.name}: ${tunnelled} runs tunnelled`);
  }
});

test('a fast box crosses every road join without being thrown off', () => {
  assert.ok(results.joins.length > 0, 'no joins were found to test');
  for (const { configuration, rows, passed } of results.fast) {
    assert.equal(passed, rows.length, `${configuration.name}: ${rows.length - passed} of ${rows.length} runs did not pass`);
  }
});
