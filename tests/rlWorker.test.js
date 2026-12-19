/** The bridge protocol (docs/rl-contract.md), on both backends. No Python is involved. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { runWorker } from './helpers/workerRun.js';

const OBS_SIZE = 19;
const ACTION_SIZE = 2;
/** One decision lasts at least one tick, so this limit truncates after the first decision. */
const TRUNCATE_AT_ONCE = Object.freeze({ timeLimitS: 1 / 60 });
const IDLE = [0, 0];

for (const backend of ['stub', 'real']) {
  test(`${backend}: the handshake gives the sizes, the bounds and one reply per request`, () => {
    const { status, replies } = runWorker({ backend, nEnvs: 2 }, [{ type: 'hello' }, { type: 'close' }]);
    assert.equal(status, 0);
    assert.equal(replies.length, 1);
    const [ready] = replies;
    assert.equal(ready.type, 'ready');
    assert.equal(ready.nEnvs, 2);
    assert.equal(ready.obsSize, OBS_SIZE);
    assert.equal(ready.actionSize, ACTION_SIZE);
    assert.deepEqual(ready.obsLow, Array(OBS_SIZE).fill(-1));
    assert.deepEqual(ready.obsHigh, Array(OBS_SIZE).fill(1));
    assert.deepEqual(ready.actionLow, [-1, -1]);
    assert.deepEqual(ready.actionHigh, [1, 1]);
  });

  test(`${backend}: bad messages get an error reply and the worker carries on`, () => {
    const { status, replies } = runWorker({ backend }, [
      { type: 'hello' },
      { type: 'step', actions: [IDLE] },
      { type: 'reset' },
      '{',
      { type: 'sideways' },
      { type: 'step', actions: [[0, 2]] },
      { type: 'step', actions: [IDLE, IDLE] },
      { type: 'step', actions: [[0, null]] },
      { type: 'reset', options: [{ nonsense: 1 }] },
      { type: 'reset', seeds: [1.5] },
      { type: 'step', actions: [IDLE] },
      { type: 'close' },
    ]);
    assert.equal(status, 0);
    const types = replies.map((r) => r.type);
    assert.deepEqual(types, ['ready', 'error', 'reset', 'error', 'error', 'error', 'error', 'error', 'error', 'error', 'step']);
    assert.match(replies[1].message, /reset before step/);
  });

  test(`${backend}: a finished environment is reset inside the worker and keeps its last observation in info.terminalObs`, () => {
    const config = { backend, nEnvs: 2, autoReset: true, start: { mode: 'fixed' }, ...TRUNCATE_AT_ONCE };
    const { status, replies } = runWorker(config, [
      { type: 'hello' }, { type: 'reset' },
      { type: 'step', actions: [IDLE, IDLE] }, { type: 'step', actions: [IDLE, IDLE] }, { type: 'close' },
    ]);
    assert.equal(status, 0);
    const [, reset, first, second] = replies;
    assert.deepEqual(first.truncated, [true, true]);
    assert.deepEqual(first.terminated, [false, false]);
    for (const [i, info] of first.info.entries()) {
      assert.equal(info.termination, 'time-limit');
      assert.equal(info.terminalObs.length, OBS_SIZE);
      assert.equal(first.obs[i].length, OBS_SIZE);
      assert.deepEqual(first.obs[i], reset.obs[i], 'the new episode starts from the same fixed start');
    }
    assert.deepEqual(second, first);
  });

  test(`${backend}: the same seeds give the same random starts and different seeds do not`, () => {
    const resetObs = (seeds) => runWorker({ backend, nEnvs: 2 }, [{ type: 'hello' }, { type: 'reset', seeds }, { type: 'close' }]).replies[1].obs;
    assert.deepEqual(resetObs([5, 6]), resetObs([5, 6]));
    if (backend === 'real') assert.notDeepEqual(resetObs([5, 6]), resetObs([7, 8]));
  });

  test(`${backend}: without auto-reset a finished episode must be reset before the next step`, () => {
    const config = { backend, nEnvs: 1, autoReset: false, ...TRUNCATE_AT_ONCE };
    const { replies } = runWorker(config, [
      { type: 'hello' }, { type: 'reset' }, { type: 'step', actions: [IDLE] }, { type: 'step', actions: [IDLE] },
      { type: 'reset' }, { type: 'step', actions: [IDLE] }, { type: 'close' },
    ]);
    assert.deepEqual(replies.map((r) => r.type), ['ready', 'reset', 'step', 'error', 'reset', 'step']);
    assert.equal(replies[2].info[0].terminalObs, undefined);
  });
}

test('real: an environment that fails on reset is restarted, and the worker keeps serving', () => {
  const { status, stderr, replies } = runWorker({ nEnvs: 1, autoReset: false }, [
    { type: 'hello' },
    { type: 'reset', options: [{ startS: 0, lateralOffset: 100000, headingOffset: 0, speed: 0 }] },
    { type: 'reset', options: [{ startS: 0, lateralOffset: 0, headingOffset: 0, speed: 0 }] },
    { type: 'step', actions: [IDLE] },
    { type: 'close' },
  ]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(replies.map((r) => r.type), ['ready', 'error', 'reset', 'step']);
  assert.match(replies[1].message, /Environment 0 failed and was restarted/);
  assert.match(replies[1].message, /No road at/);
});

test('real: explicit reset options override the random starts, an empty entry draws one', () => {
  const start = { startS: 1000, lateralOffset: 0, headingOffset: 0, speed: 0 };
  const { replies } = runWorker({ nEnvs: 2, autoReset: false }, [
    { type: 'hello' }, { type: 'reset', seeds: [1, 2], options: [start, {}] }, { type: 'close' },
  ]);
  const [, reset] = replies;
  const again = runWorker({ nEnvs: 2, autoReset: false }, [{ type: 'hello' }, { type: 'reset', seeds: [3, 4], options: [start, {}] }, { type: 'close' }]).replies[1];
  assert.deepEqual(reset.obs[0], again.obs[0], 'the explicit start does not depend on the seed');
  assert.notDeepEqual(reset.obs[1], again.obs[1], 'the drawn start does');
  assert.deepEqual(reset.info[0], { termination: null, progress: 0, sMax: 0, laps: 0, lapTime: 0, surfaces: reset.info[0].surfaces, speedMps: 0 });
  assert.equal(reset.info[0].surfaces.length, 4);
});

test('the worker refuses settings it does not know, and says why', () => {
  for (const bad of [{ nEnvss: 2 }, { start: { mode: 'sideways' } }, { start: { moed: 'fixed' } }, { reward: { crashPenalty2: 1 } }, { backend: 'gpu' }]) {
    const result = spawnSync(process.execPath, ['src/rl/worker.js', JSON.stringify(bad)], { encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 1, JSON.stringify(bad));
    assert.equal(JSON.parse(result.stdout).type, 'error');
  }
});

test('the demo\'s policy backend uses 19 observations, two actions and four ticks per decision', () => {
  const config = { backend: 'policy', nEnvs: 1, autoReset: true, start: { mode: 'fixed' }, timeLimitS: 8 / 60 };
  const { status, stderr, replies } = runWorker(config, [
    { type: 'hello' },
    { type: 'reset', seeds: [42], options: [{ startS: 0 }] },
    { type: 'step', actions: [[1, 0.5]] },
    { type: 'step', actions: [[1, 0.5]] },
    { type: 'close' },
  ]);
  assert.equal(status, 0, stderr);
  const [spec, reset, first, last] = replies;
  assert.deepEqual(spec.obsLow, Array(19).fill(-1));
  assert.deepEqual(spec.obsHigh, Array(19).fill(1));
  assert.deepEqual(spec.actionLow, [-1, -1]);
  assert.deepEqual(spec.actionHigh, [1, 1]);
  assert.equal(first.info[0].simTime, 4 / 60);
  assert.deepEqual(first.obs[0].slice(4, 6), [1, 0.5]);
  assert.equal(last.info[0].termination, 'time-limit');
  assert.equal(last.truncated[0], true);
  assert.equal(last.info[0].terminalObs.length, 19);
  assert.deepEqual(last.obs[0], reset.obs[0]);
});

test('real: an explicit reset may carry its own segment end, and the episode ends there', () => {
  const segmentEndS = 1530;
  const start = { startS: 1500, lateralOffset: 0, headingOffset: 0, speed: 20, segmentEndS };
  const steps = Array(120).fill({ type: 'step', actions: [[0, 0.2]] });
  const { replies } = runWorker({ nEnvs: 1, autoReset: false, start: { mode: 'fixed' } }, [
    { type: 'hello' }, { type: 'reset', options: [start] }, ...steps, { type: 'close' },
  ]);
  const done = replies.filter((r) => r.type === 'step').find((r) => r.terminated[0] || r.truncated[0]);
  assert.equal(done.info[0].termination, 'segmentDone');
  assert.equal(done.info[0].start.segmentEndS, segmentEndS);
  assert.ok(done.info[0].sMax >= segmentEndS - start.startS && done.info[0].sMax < segmentEndS - start.startS + 5);
});
