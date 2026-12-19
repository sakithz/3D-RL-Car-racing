import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

for (const backend of ['stub', 'real']) {
  test(backend + ' worker batches, recovers from errors and preserves terminal observations', () => {
    const init = { op: 'init', count: 2, backend, auto: true, config: { timeLimitS: 1 / 60 } };
    const reset = { op: 'reset', rows: [{}, {}] };
    const step = { op: 'step', rows: [[0, 1, 0], [0, 0, 0]] };
    const bad = { op: 'step', rows: [[0, 1, 0], [0, 0, -1]] };
    const input = [init, reset, '{', bad, step, step, { op: 'close' }]
      .map(m => typeof m === 'string' ? m : JSON.stringify(m)).join('\n') + '\n';
    const result = spawnSync(process.execPath, ['src/rl/worker.js'], { input, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
    const replies = result.stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(replies.length, 7);
    const [hello, initial, malformed, invalid, first, next, closed] = replies;
    assert.deepEqual(hello.data.low, [-1, -1, 0]);
    assert.ok(malformed.error && invalid.error);
    assert.equal(first.data.length, 2);
    for (const [i, row] of first.data.entries()) {
      assert.equal(row.truncated, true);
      assert.equal(row.info.terminal_observation.length, hello.data.fields.length);
      assert.deepEqual(row.obs, initial.data[i]);
    }
    assert.deepEqual(first, next);
    assert.equal(closed.data, null);
  });
}

test('policy bridge uses 19 observations, two actions and four ticks per decision', () => {
  const input = [
    { op: 'init', backend: 'policy', count: 1, auto: true, config: { timeLimitS: 8 / 60 } },
    { op: 'reset', rows: [{ seed: 42 }] },
    { op: 'step', rows: [[1, 0.5]] },
    { op: 'step', rows: [[1, 0.5]] },
    { op: 'close' },
  ].map(message => JSON.stringify(message)).join('\n') + '\n';
  const result = spawnSync(process.execPath, ['src/rl/worker.js'], { input, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
  const [spec, [reset], [first], [last]] = result.stdout.trim().split('\n').map(line => JSON.parse(line).data);
  assert.deepEqual(spec.obsLow, Array(19).fill(-1));
  assert.deepEqual(spec.obsHigh, Array(19).fill(1));
  assert.deepEqual(spec.low, [-1, -1]);
  assert.deepEqual(spec.high, [1, 1]);
  assert.equal(first.info.simTime, 4 / 60);
  assert.deepEqual(first.obs.slice(4, 6), [1, 0.5]);
  assert.equal(last.info.reason, 'time-limit');
  assert.equal(last.truncated, true);
  assert.equal(last.info.terminal_observation.length, 19);
  assert.deepEqual(last.obs, reset);
});
