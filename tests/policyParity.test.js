import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { loadPolicy } from '../src/ai/policyRunner.js';
import { OBSERVATION_SIZE } from '../src/rl/obsBuilder.js';
import { createPolicyEnv } from '../src/rl/policyEnv.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';
import rollout from './fixtures/rollout.json' with { type: 'json' };

const SAMPLES = 1000;
const DECISIONS = 500;
const SAMPLE_TOLERANCE = 1e-4;
const ACTION_TOLERANCE = 1e-3;
const PROGRESS_TOLERANCE_M = 1e-3;
const ACTION_SIZE = 2;
let policy;

before(async () => {
  const model = await readFile(new URL('../public/policy.onnx', import.meta.url));
  policy = await loadPolicy(model);
});
after(() => policy?.dispose());

function maxError(actual, expected) {
  return Math.max(...actual.map((a, i) => Math.abs(a - expected[i])));
}

test('WASM deterministic actions match 1,000 SB3 predictions', async (t) => {
  const bytes = await readFile(new URL('./fixtures/policy.f32', import.meta.url));
  const width = OBSERVATION_SIZE + ACTION_SIZE;
  assert.equal(bytes.length, SAMPLES * width * Float32Array.BYTES_PER_ELEMENT);
  const data = new Float32Array(bytes.buffer, bytes.byteOffset, SAMPLES * width);
  let peak = 0;
  for (let i = 0; i < data.length; i += width) {
    const action = await policy.predict(data.subarray(i, i + OBSERVATION_SIZE));
    const error = maxError(action, data.subarray(i + OBSERVATION_SIZE, i + width));
    assert.ok(error <= SAMPLE_TOLERANCE, `Sample ${i / width + 1}: error ${error}`);
    peak = Math.max(peak, error);
  }
  t.diagnostic(`Maximum action error ${peak}`);
});

test('500 closed-loop decisions match evaluate.py across episode boundaries', async (t) => {
  assert.equal(rollout.steps.length, DECISIONS);
  const env = await createPolicyEnv({ scene: await loadCollisionScene() });
  t.after(env.dispose);
  let obs = env.reset({ seed: rollout.seed });
  let firstAction, firstProgress, firstMismatch, progress;
  let peakAction = 0, peakProgress = 0;
  for (const [index, expected] of rollout.steps.entries()) {
    const action = await policy.predict(obs);
    const row = env.step(action);
    const error = maxError(action, expected.action);
    progress = row.info.progressM;
    const drift = Math.abs(progress - expected.progress);
    if (error) firstAction ??= index + 1;
    if (drift) firstProgress ??= index + 1;
    if (error > ACTION_TOLERANCE || row.info.reason !== expected.reason) firstMismatch ??= index + 1;
    peakAction = Math.max(peakAction, error);
    peakProgress = Math.max(peakProgress, drift);
    obs = row.terminated || row.truncated ? env.reset() : row.obs;
  }
  t.diagnostic(JSON.stringify({ firstAction, firstProgress, peakAction, peakProgress, progress }));
  assert.equal(firstMismatch, undefined, `Action or termination mismatch at decision ${firstMismatch}`);
  assert.ok(peakProgress <= PROGRESS_TOLERANCE_M, `Maximum drift ${peakProgress} m`);
  assert.equal(progress, rollout.steps.at(-1).progress);
});
