import assert from 'node:assert/strict';
import test from 'node:test';
import { createLapProgress } from '../src/track/lapProgress.js';
import { lapLength, loadCentreline, pointAt } from '../src/track/centreline.js';
import { createDistanceProgress, fromLapProgress } from '../src/rl/progress.js';

test('distance travelled adds up the planar distance moved since reset', () => {
  const source = createDistanceProgress();
  source.reset(0, { x: 0, z: 0 });
  assert.equal(source.getProgress({ x: 3, z: 4 }), 5);
  assert.equal(source.getProgress({ x: 3, z: 4 + 12 }), 5 + 12);
  // Standing still adds nothing, and moving back does not take progress away.
  assert.equal(source.getProgress({ x: 3, z: 16 }), 17);
  assert.equal(source.getProgress({ x: 3, z: 0 }), 17 + 16);
});

test('distance travelled starts again after reset', () => {
  const source = createDistanceProgress();
  source.reset(0, { x: 0, z: 0 });
  source.getProgress({ x: 10, z: 0 });
  source.reset(0, { x: 50, z: 50 });
  assert.equal(source.getProgress({ x: 50, z: 51 }), 1);
});

test('the lap adapter reports the lap progress sMax, which only counts metres gained', () => {
  const centreline = loadCentreline();
  const direct = createLapProgress(centreline);
  const source = fromLapProgress(createLapProgress(centreline));
  const start = pointAt(1000);
  direct.reset(1000);
  source.reset(1000);
  for (let i = 1; i <= 30; i++) {
    const ahead = pointAt(1000 + i * 2);
    const sample = { x: ahead.x, z: ahead.z, headingRad: ahead.headingRad, speed: 20, dt: 0.1 };
    const expected = direct.update(sample).sMax;
    assert.equal(source.getProgress(sample), expected);
  }
  // Going back to the start does not reduce progress.
  assert.ok(source.getProgress({ x: start.x, z: start.z, headingRad: start.headingRad, speed: 0, dt: 0.1 }) >= 58);
});

test('the lap adapter starts from zero after reset, wrapping the lap', () => {
  const source = fromLapProgress(createLapProgress(loadCentreline()));
  source.reset(lapLength - 10);
  const p = pointAt(lapLength - 10 + 3);
  const gained = source.getProgress({ x: p.x, z: p.z, headingRad: p.headingRad, speed: 3, dt: 1 });
  assert.ok(gained > 0 && gained < 6, `gained ${gained}`);
});
