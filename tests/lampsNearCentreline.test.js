import assert from 'node:assert/strict';
import test from 'node:test';
import { lampsNearCentreline } from '../tools/lib/lampsNearCentreline.js';

/** A 400 m loop whose first leg runs along +Z; road is 4 m to the left and 6 m to the right. */
const samples = [];
const corners = [[0, 0], [0, 100], [100, 100], [100, 0]];
corners.forEach(([x, z], c) => {
  const [nx, nz] = corners[(c + 1) % 4];
  for (let k = 0; k < 50; k++) {
    samples.push({ s: c * 100 + k * 2, x: x + (nx - x) * k / 50, z: z + (nz - z) * k / 50,
      headingRad: Math.atan2(nx - x, nz - z), leftHalfWidth: 4, rightHalfWidth: 6 });
  }
});
const centreline = { lapLength: 400, samples };
const find = (x, z) => lampsNearCentreline(centreline, [[x, 0, z, 0]], 1);

test('a lamp within the left half-width plus the margin is listed as left', () => {
  const [lamp] = find(4.8, 50);
  assert.equal(lamp.side, 'left');
  assert.ok(Math.abs(lamp.offsetM - 4.8) < 0.01 && Math.abs(lamp.s - 50) < 0.5);
});

test('a lamp just beyond the left limit is not listed', () => {
  assert.deepEqual(find(5.2, 50), []);
});

test('the right side uses the right half-width', () => {
  assert.equal(find(-6.8, 50)[0].side, 'right');
  assert.deepEqual(find(-7.2, 50), []);
});

test('reports whether the post is on the asphalt or in the margin, and keeps its index', () => {
  const lamps = lampsNearCentreline(centreline, [[50, 0, 50, 0], [3, 0, 50, 0], [4.5, 0, 50, 0]], 1);
  assert.deepEqual(lamps.map(({ index, onAsphalt }) => [index, onAsphalt]), [[1, true], [2, false]]);
});
