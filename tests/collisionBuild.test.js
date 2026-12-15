import assert from 'node:assert/strict';
import test from 'node:test';
import { DRIVABLE_GROUPS } from '../src/track/collisionGroups.js';
import { createPlanIndex } from '../tools/lib/planIndex.js';
import { applyNearRoadRule } from '../tools/lib/nearRoad.js';
import { assignGroups } from '../tools/lib/regionRules.js';
import { bridgeSeams } from '../tools/lib/seamBridge.js';

/** A flat square of road from x0 to x1 and z 0 to 10, at height y, as two triangles. */
const square = (x0, x1, y = 0) => [
  [[x0, y, 0], [x1, y, 0], [x1, y, 10]],
  [[x0, y, 0], [x1, y, 10], [x0, y, 10]],
];

const piece = (name, triangles, group = 'road') => ({
  name,
  entry: { group, material: name },
  triangles,
  groups: triangles.map(() => group),
});

test('planIndex finds the covering triangle and its height', () => {
  const index = createPlanIndex(square(0, 10, 2));
  assert.ok(index.coveringAt(5, 5).length > 0);
  assert.deepEqual(index.coveringAt(20, 5), []);
  assert.ok(Math.abs(index.heightOn(index.coveringAt(5, 5)[0], 5, 5) - 2) < 1e-9);
});

test('planIndex distance is zero inside a triangle and the plan gap outside', () => {
  const index = createPlanIndex(square(0, 10));
  assert.equal(index.distanceTo(5, 5, 20), 0);
  assert.ok(Math.abs(index.distanceTo(13, 5, 20) - 3) < 1e-9);
  assert.equal(index.distanceTo(40, 5, 20), Infinity);
});

test('a polygon group region only regroups road meshes, not walls inside the same polygon', () => {
  const regions = [
    {
      id: 'pit-lane',
      action: 'group',
      group: 'pit-lane',
      type: 'polygon',
      polygon: [[-1, -1], [11, -1], [11, 11], [-1, 11]],
    },
  ];
  const road = assignGroups(square(0, 10), { material: 'road', group: 'road' }, regions);
  assert.deepEqual(road.groups, ['pit-lane', 'pit-lane']);
  const wall = assignGroups(square(0, 10), { material: 'wall', group: 'wall' }, regions);
  assert.deepEqual(wall.groups, ['wall', 'wall']);
});

test('near-road rule keeps walls within the limit and drops the rest', () => {
  const road = piece('road/road', square(0, 10));
  const wall = {
    name: 'wall/wall',
    entry: { group: 'wall', nearRoadMetres: 5 },
    triangles: [
      [[12, 0, 2], [12, 0, 4], [13, 0, 3]], // about 2 m from the road
      [[30, 0, 2], [30, 0, 4], [31, 0, 3]], // about 20 m away
    ],
    groups: ['wall', 'wall'],
  };
  const counts = applyNearRoadRule([road, wall], DRIVABLE_GROUPS);
  assert.deepEqual(counts['wall/wall'], { kept: 1, dropped: 1 });
  assert.deepEqual(wall.groups, ['wall', null]);
});

test('seam bridge fills a narrow level gap once, from the lower-index piece', () => {
  const left = piece('road/left', square(0, 10));
  const right = piece('road/right', square(10.1, 20));
  const report = bridgeSeams([left, right], DRIVABLE_GROUPS);
  assert.equal(report.filled.count, 1);
  assert.equal(right.triangles.length, 2, 'the higher-index piece gets no skirt');
  assert.equal(left.triangles.length, 4, 'the lower-index piece gets two skirt triangles');
  assert.ok(Math.abs(report.filled.length - 10) < 1e-9);
});

test('seam bridge joins a road group and a pit-lane group cut from the same source mesh', () => {
  const mesh = {
    name: 'mesh/Object_32',
    entry: { group: null, material: 'mesh' },
    triangles: [...square(0, 10), ...square(10.1, 20)],
    groups: [...square(0, 10).map(() => 'road'), ...square(10.1, 20).map(() => 'pit-lane')],
  };
  const report = bridgeSeams([mesh], DRIVABLE_GROUPS);
  assert.equal(report.filled.count, 1, 'a seam between two groups of one mesh must not be skipped');
});

test('seam bridge reports a height step instead of filling it', () => {
  const left = piece('road/left', square(0, 10, 0));
  const right = piece('road/right', square(10.1, 20, 0.2));
  const report = bridgeSeams([left, right], DRIVABLE_GROUPS);
  assert.equal(report.filled.count, 0);
  assert.equal(report.steps.length, 1);
  assert.equal(left.triangles.length, 2);
});

test('seam bridge ignores gaps wider than the road edge limit', () => {
  const left = piece('road/left', square(0, 10));
  const right = piece('road/right', square(11, 20));
  const report = bridgeSeams([left, right], DRIVABLE_GROUPS);
  assert.equal(report.filled.count, 0);
  assert.equal(report.steps.length, 0);
});
