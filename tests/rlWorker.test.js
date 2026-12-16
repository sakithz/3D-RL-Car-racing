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
