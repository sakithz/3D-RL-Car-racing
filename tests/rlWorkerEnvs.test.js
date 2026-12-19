import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerEnvs } from '../src/rl/workerEnvs.js';

function fakeBackend({ failCreateAt = [] } = {}) {
  const state = { created: 0, disposed: [], disposeErrors: [], failCreateAt: new Set(failCreateAt) };
  state.create = async (settings) => {
    if (state.failCreateAt.has(state.created + 1)) {
      state.failCreateAt.delete(state.created + 1);
      throw new Error('create failed');
    }
    const id = state.created + 1;
    state.created = id;
    return {
      id,
      settings,
      dispose() {
        state.disposed.push(id);
        if (state.disposeErrors.includes(id)) throw new Error(`dispose ${id} failed`);
      },
    };
  };
  return state;
}

test('createAll opens every slot once and ensure reuses the open environment', async () => {
  const backend = fakeBackend();
  const pool = createWorkerEnvs({ count: 2, settingsFor: (index) => ({ index, seed: index + 1 }), create: backend.create });
  const [first, second] = await pool.createAll();
  assert.equal(backend.created, 2);
  assert.deepEqual(first.settings, { index: 0, seed: 1 });
  assert.equal(await pool.ensure(0), first);
  assert.equal(await pool.ensure(1), second);
  assert.equal(backend.created, 2);
  pool.dispose();
  assert.deepEqual(backend.disposed, [1, 2]);
});

test('restart disposes the failed environment and replaces it with a fresh one', async () => {
  const backend = fakeBackend();
  const pool = createWorkerEnvs({ count: 2, settingsFor: (index) => ({ index }), create: backend.create });
  const [first, second] = await pool.createAll();
  const replacement = await pool.restart(0);
  assert.equal(replacement.id, 3);
  assert.deepEqual(replacement.settings, { index: 0 });
  assert.deepEqual(backend.disposed, [first.id]);
  assert.equal(await pool.ensure(0), replacement);
  assert.equal(await pool.ensure(1), second);
  assert.equal(backend.created, 3);
  pool.dispose();
  assert.deepEqual(backend.disposed, [1, 3, 2]);
});

test('a failed dispose is reported and does not block the replacement', async () => {
  const backend = fakeBackend();
  backend.disposeErrors.push(1);
  const reported = [];
  const pool = createWorkerEnvs({
    count: 1,
    settingsFor: () => ({}),
    create: backend.create,
    onDisposeError: (error) => reported.push(error.message),
  });
  await pool.createAll();
  const replacement = await pool.restart(0);
  assert.equal(replacement.id, 2);
  assert.deepEqual(reported, ['dispose 1 failed']);
  pool.dispose();
  assert.deepEqual(backend.disposed, [1, 2]);
});

test('dispose is idempotent and a slot with no open environment can be created later', async () => {
  const backend = fakeBackend({ failCreateAt: [2] });
  const pool = createWorkerEnvs({ count: 2, settingsFor: (index) => ({ index }), create: backend.create });
  await assert.rejects(pool.createAll(), /create failed/);
  assert.equal(backend.created, 1);
  pool.dispose();
  assert.deepEqual(backend.disposed, [1], 'the caller can dispose the environments that were created');
  assert.equal((await pool.ensure(0)).id, 2, 'a missing environment is created on demand');
  assert.equal((await pool.ensure(1)).id, 3);
  pool.dispose();
  pool.dispose();
  assert.deepEqual(backend.disposed, [1, 2, 3]);
});
