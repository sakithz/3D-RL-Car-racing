import { spawnSync } from 'node:child_process';

/** Settings for talking to the bridge worker from a test. */
export const WORKER_RUN = Object.freeze({
  /** Longest a worker run may take, ms. */
  timeoutMs: 120000,
  /** Largest worker output accepted, bytes. */
  maxBufferBytes: 512 * 1024 * 1024,
});

/**
 * Starts a worker with the given settings, sends every message on its own line, closes it, and
 * returns every reply parsed. A message ending the input with {type:'close'} gets no reply.
 */
export function runWorker(config, messages) {
  const input = messages.map((m) => (typeof m === 'string' ? m : JSON.stringify(m))).join('\n') + '\n';
  const result = spawnSync(process.execPath, ['src/rl/worker.js', JSON.stringify(config)], {
    input,
    encoding: 'utf8',
    timeout: WORKER_RUN.timeoutMs,
    maxBuffer: WORKER_RUN.maxBufferBytes,
  });
  return {
    status: result.status,
    stderr: result.stderr,
    replies: result.stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)),
  };
}
