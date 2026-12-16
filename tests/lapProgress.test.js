import assert from 'node:assert/strict';
import test from 'node:test';
import { TRACK } from '../src/config.js';
import { loadCentreline, pointAt } from '../src/track/centreline.js';
import { createCentreline, poseAt, projectOntoCentreline } from '../src/track/checkpoints.js';
import { createLapProgress } from '../src/track/lapProgress.js';
import { LAP_WAYPOINTS } from '../tools/lib/lapWaypoints.js';

const spa = loadCentreline();
const L = spa.lapLength;
const dt = 1 / 60;
const close = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} ${actual} != ${expected} ± ${tolerance}`);
const along = (a, b, length = L) => {
  const d = (((a - b) % length) + length) % length;
  return Math.min(d, length - d);
};
/** A car sample `offset` metres left of the centreline at `s`, pointing `yaw` radians left of the track. */
function carAt(s, offset = 0, yaw = 0, speed = 40) {
  const { x, z, headingRad } = pointAt(s);
  return { x: x + offset * Math.cos(headingRad), z: z - offset * Math.sin(headingRad), headingRad: headingRad + yaw, speed, dt };
}
function driveTo(progress, from, to, step = 1, offset = 0) {
  let last;
  const direction = Math.sign(to - from);
  for (let s = from; direction * (to - s) >= 0; s += direction * step) last = progress.update(carAt(s, offset));
  return last;
}

test('returns exactly the agreed fields', () => {
  assert.deepEqual(Object.keys(createLapProgress(spa).update(carAt(0))).sort(),
    ['headingError', 'laps', 'lateralOffset', 'progressDelta', 's', 'sMax', 'wrongWay']);
});

test('a simulated lap advances s to the lap length and counts one lap', () => {
  const progress = createLapProgress(spa);
  let total = 0;
  let result;
  for (let s = 0; s <= L + 5; s += 0.7) {
    result = progress.update(carAt(s));
    total += result.progressDelta;
    assert.ok(along(result.s, s) < 1.5, `s ${s} tracked as ${result.s}`);
    assert.equal(result.laps, result.sMax >= L ? 1 : 0);
  }
  assert.equal(result.laps, 1);
  close(total, result.sMax, 1e-6);
  close(result.sMax, L + 5, 2);
});

test('three laps count three laps', () => {
  const progress = createLapProgress(spa);
  assert.equal(driveTo(progress, 0, 3 * L + 10, 1.5).laps, 3);
});

for (const offset of [-3, 3]) {
  test(`tracks a whole lap driven ${offset} m off the centreline`, () => {
    const progress = createLapProgress(spa);
    for (let s = 0; s < L; s += 1) {
      const result = progress.update(carAt(s, offset));
      // At the 7 m radius kink in La Source, a point 3 m outside projects up to about 9 m behind.
      assert.ok(along(result.s, s) < 10, `s ${s} tracked as ${result.s}`);
    }
  });
}

test('lateralOffset is signed, left positive', () => {
  const progress = createLapProgress(spa);
  progress.reset(6400);
  close(progress.update(carAt(6400, 2.5)).lateralOffset, 2.5, 0.1);
  close(progress.update(carAt(6400, -1.5)).lateralOffset, -1.5, 0.1);
});

test('headingError is the signed angle from the track tangent to the car, wrapped', () => {
  const progress = createLapProgress(spa);
  close(progress.update(carAt(0, 0, 0.3)).headingError, 0.3, 0.02);
  close(progress.update(carAt(0, 0, -0.3)).headingError, -0.3, 0.02);
  close(progress.update(carAt(0, 0, 2 * Math.PI + 0.1)).headingError, 0.1, 0.02);
});

test('wrongWay is true when the car points against the track', () => {
  const progress = createLapProgress(spa);
  assert.equal(progress.update(carAt(0, 0, 0.5)).wrongWay, false);
  assert.equal(progress.update(carAt(0, 0, 2.5)).wrongWay, true);
  assert.equal(progress.update(carAt(0, 0, -2.5)).wrongWay, true);
});

test('sMax never decreases, and driving back over old ground earns nothing', () => {
  const progress = createLapProgress(spa);
  const forward = driveTo(progress, 0, 300);
  for (let s = 300; s >= 100; s--) {
    const result = progress.update(carAt(s));
    close(result.sMax, forward.sMax, 1e-9);
    close(result.progressDelta, 0, 1e-9);
  }
  for (let s = 100; s <= 299; s++) close(progress.update(carAt(s)).progressDelta, 0, 1e-9);
  assert.ok(driveTo(progress, 300, 320).sMax > forward.sMax);
});

test('reversing over the start line does not count a lap', () => {
  const progress = createLapProgress(spa);
  const result = driveTo(progress, 0, -200);
  assert.equal(result.laps, 0);
  close(result.s, L - 200, 2);
  assert.equal(driveTo(progress, -200, 10).laps, 0);
});

test('s never moves more than 5 m in a step, even if the car teleports', () => {
  const progress = createLapProgress(spa);
  let previous = progress.update(carAt(0)).s;
  for (const target of [25, 25, 25, 3000, 3000, 6000, 6000, 10, 10]) {
    const { s } = progress.update(carAt(target));
    assert.ok(along(s, previous) <= 5 + 1e-9, `${previous} -> ${s}`);
    previous = s;
  }
});

test('a point beside a distant part of the lap does not capture the projection', () => {
  const progress = createLapProgress(spa);
  driveTo(progress, 0, 100);
  const result = progress.update(carAt(3500));
  assert.ok(along(result.s, 100) <= 5);
  assert.equal(result.laps, 0);
});

test('reset places the tracker at any s, with no progress or laps credited', () => {
  const progress = createLapProgress(spa);
  driveTo(progress, 0, L + 50, 2);
  progress.reset(4321);
  const result = progress.update(carAt(4321));
  close(result.s, 4321, 1);
  assert.equal(result.laps, 0);
  assert.ok(result.progressDelta < 1);
});

test('after a random start, a lap is a full lap length from that start', () => {
  const progress = createLapProgress(spa);
  progress.reset(L - 100);
  assert.equal(driveTo(progress, L - 100, L + 100).laps, 0);
  assert.equal(driveTo(progress, L + 100, 2 * L - 90).laps, 1);
});

// The 0.3% cases: on the old waypoint centreline, a point 3 m to one side of the line at s
// projected (nearest point over the whole lap) more than 2 m away from s.
test('the old global-projection jump cases resolve to the right place', () => {
  const scale = TRACK.metresPerSourceUnit;
  const old = createCentreline(LAP_WAYPOINTS.map((p) => p.map((v) => v * scale)));
  const cases = [];
  for (let s = 0; s < old.length; s += 5) {
    const { position: [x, z], tangent: [tx, tz] } = poseAt(old, s);
    for (const offset of [-3, 3]) {
      const point = [x - tz * offset, z + tx * offset];
      const error = along(projectOntoCentreline(old, point).distance, s, old.length);
      if (error > 2) cases.push({ x: point[0], z: point[1] });
    }
  }
  assert.ok(cases.length >= 9, `found ${cases.length} old cases`);

  // Where each of those world points truly is on the new centreline: brute-force nearest sample.
  let checked = 0;
  for (const point of cases) {
    let best = { distance: Infinity };
    for (const sample of spa.samples) {
      const distance = Math.hypot(sample.x - point.x, sample.z - point.z);
      if (distance < best.distance) best = { distance, s: sample.s };
    }
    const progress = createLapProgress(spa);
    progress.reset(best.s - 3);
    const result = progress.update({ ...point, headingRad: pointAt(best.s).headingRad, speed: 40, dt });
    assert.ok(along(result.s, best.s) < 2.5, `${JSON.stringify(point)}: expected s ${best.s}, got ${result.s}`);
    checked++;
  }
  assert.equal(checked, cases.length);
});
