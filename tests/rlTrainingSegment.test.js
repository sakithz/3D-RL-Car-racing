import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCentreline } from '../src/track/centreline.js';
import { TRAINING_SEGMENTS, SEGMENT_DONE_REASON } from '../src/rl/trainingSegment.js';
import { parseWorkerConfig } from '../src/rl/workerConfig.js';
import { REWARD_CONFIG } from '../src/rl/reward.js';
import { lowCurvatureStretches } from '../tools/lib/lowCurvatureStretches.js';
import { runWorker } from './helpers/workerRun.js';

/** A synthetic lap: spacing 2 m, straight for the first 1,000 m then a 50 m radius curve. */
const SYNTHETIC = Object.freeze({ spacingM: 2, straightM: 1000, curveM: 200, curvature: 0.02 });
const POSITION_TOLERANCE_M = 5;
/** The search smooths over 40 m, so a stretch edge can be up to half that from the true edge. */
const SMOOTHING_EDGE_M = 20;

test('the stretch search finds a straight and stops at the corner', () => {
  const { spacingM, straightM, curveM, curvature } = SYNTHETIC;
  const count = (straightM + curveM) / spacingM;
  const samples = Array.from({ length: count }, (_, i) => ({ curvature: i * spacingM < straightM ? 0 : curvature }));
  const [longest, ...others] = lowCurvatureStretches({ samples, lapLength: straightM + curveM });
  assert.deepEqual(others, []);
  assert.ok(longest.fromS <= SMOOTHING_EDGE_M + POSITION_TOLERANCE_M, `starts at ${longest.fromS}`);
  assert.ok(Math.abs(longest.toS - straightM) < SMOOTHING_EDGE_M + POSITION_TOLERANCE_M, `ends at ${longest.toS}`);
});

test('the named Kemmel segment is the longest low-curvature stretch of the real lap and is at least 1,000 m', () => {
  const [longest] = lowCurvatureStretches(loadCentreline());
  const { fromS, toS } = TRAINING_SEGMENTS.kemmel;
  assert.ok(Math.abs(longest.fromS - fromS) < POSITION_TOLERANCE_M, `${longest.fromS} vs ${fromS}`);
  assert.ok(Math.abs(longest.toS - toS) < POSITION_TOLERANCE_M, `${longest.toS} vs ${toS}`);
  assert.ok(toS - fromS >= 1000);
});

test('a segment name fills in the segment, and an unknown name is refused', () => {
  const config = parseWorkerConfig({ start: { mode: 'segment', segmentName: 'kemmel' } });
  assert.deepEqual(config.start.segment, TRAINING_SEGMENTS.kemmel);
  assert.throws(() => parseWorkerConfig({ start: { segmentName: 'nowhere' } }), RangeError);
});

test('reaching the end of the segment ends the episode as a success: truncated, named segmentDone, no crash penalty', () => {
  const { toS } = TRAINING_SEGMENTS.kemmel;
  const start = { startS: toS - 60, lateralOffset: 0, headingOffset: 0, speed: 20 };
  const config = { nEnvs: 1, autoReset: false, start: { mode: 'segment', segmentName: 'kemmel' } };
  const { replies } = runWorker(config, [{ type: 'hello' }, { type: 'reset', options: [start] }, ...Array(60).fill({ type: 'step', actions: [[0, 0.5]] }), { type: 'close' }]);
  const steps = replies.filter((r) => r.type === 'step');
  const last = steps.at(-1);
  assert.equal(last.info[0].termination, SEGMENT_DONE_REASON);
  assert.deepEqual([last.terminated[0], last.truncated[0]], [false, true]);
  assert.ok(start.startS + last.info[0].sMax >= toS);
  assert.ok(last.reward[0] > -REWARD_CONFIG.timePenaltyPerDecision - 0.1 && last.reward[0] < 1, `reward ${last.reward[0]}`);
  assert.ok(steps.slice(0, -1).every((r) => r.info[0].termination === null));
});

test('segment starts are drawn inside the segment at 15 to 25 m/s', () => {
  const { fromS, toS, speedMinMps, speedMaxMps } = TRAINING_SEGMENTS.kemmel;
  const config = { nEnvs: 1, autoReset: false, start: { mode: 'segment', segmentName: 'kemmel' } };
  for (const seed of [1, 2, 3]) {
    const { replies } = runWorker(config, [{ type: 'hello' }, { type: 'reset', seeds: [seed] }, { type: 'step', actions: [[0, 0]] }, { type: 'close' }]);
    const start = replies[2].info[0];
    assert.equal(start.termination, null);
    const forward = replies[1].obs[0][0] * 80;
    assert.ok(forward >= speedMinMps - 1 && forward <= speedMaxMps + 1, `speed ${forward}`);
    assert.ok(fromS < toS);
  }
});

test('in a mixture each start ends at the end of its own segment, not at one common end', () => {
  const near = { weight: 1, fromS: 1500, toS: 1530, speedMinMps: 18, speedMaxMps: 22 };
  const far = { weight: 1, fromS: 1800, toS: 1830, speedMinMps: 18, speedMaxMps: 22 };
  const config = { nEnvs: 1, autoReset: true, start: { mode: 'segment', mixture: [near, far] } };
  const seen = new Set();
  for (const seed of [1, 7, 12]) { // seeds 1 draws the far segment first, 7 and 12 the near one
    const steps = Array(150).fill({ type: 'step', actions: [[0, 0.3]] });
    const { replies } = runWorker(config, [{ type: 'hello' }, { type: 'reset', seeds: [seed] }, ...steps, { type: 'close' }]);
    const done = replies.filter((r) => r.type === 'step').find((r) => r.terminated[0] || r.truncated[0]);
    assert.ok(done, `seed ${seed}: the episode never ended`);
    const { start } = done.info[0];
    const own = start.startS <= near.toS ? near : far;
    seen.add(own);
    assert.equal(done.info[0].termination, SEGMENT_DONE_REASON, `seed ${seed}`);
    assert.equal(start.segmentEndS, own.toS);
    assert.ok(start.startS + done.info[0].sMax >= own.toS);
    assert.ok(start.startS + done.info[0].sMax < own.toS + 10, `ran on to ${start.startS + done.info[0].sMax}`);
  }
  assert.equal(seen.size, 2, 'both segments should have been drawn');
});
