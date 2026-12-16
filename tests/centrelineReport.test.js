import assert from 'node:assert/strict';
import test from 'node:test';
import { describeCentreline } from '../tools/lib/centrelineReport.js';

const review = { narrowBelowM: 6, wideAboveM: 16 };
function loop(widths) {
  return {
    lapLength: widths.length * 2,
    samples: widths.map((width, i) => ({
      s: i * 2, x: i * 2, z: 0, headingRad: 0, leftHalfWidth: width / 2, rightHalfWidth: width / 2,
    })),
  };
}

test('reports width statistics and the fraction of samples on asphalt', () => {
  const report = describeCentreline(loop([8, 9, 10, 11, 12]), (x) => x !== 4, review);
  assert.deepEqual(report.width, { min: 8, median: 10, max: 12 });
  assert.equal(report.onAsphaltFraction, 0.8);
});

test('groups consecutive narrow and wide samples into stretches', () => {
  const report = describeCentreline(loop([10, 5, 4, 10, 17, 20, 18, 10]), () => true, review);
  assert.deepEqual(report.narrow, [{ fromS: 2, toS: 4, extremeWidth: 4 }]);
  assert.deepEqual(report.wide, [{ fromS: 8, toS: 12, extremeWidth: 20 }]);
});

test('joins a stretch that wraps through s = 0', () => {
  const report = describeCentreline(loop([5, 10, 10, 10, 4]), () => true, review);
  assert.deepEqual(report.narrow, [{ fromS: 8, toS: 0, extremeWidth: 4 }]);
});

test('finds the largest gap between consecutive samples, including the closing one', () => {
  const report = describeCentreline(loop([10, 10, 10, 10]), () => true, review);
  assert.equal(report.largestJumpM, 6);
  assert.equal(report.closureGapM, 6);
});
