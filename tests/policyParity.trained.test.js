/**
 * Parity of a TRAINED policy between SB3 (python/parity_fixture.py) and the browser's WASM runtime:
 * 1,000 recorded observations, then the closed loop on the real contract environment from segment starts.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadPolicy } from '../src/ai/policyRunner.js';
import { POLICY_CATALOG } from '../src/ai/policyCatalog.js';
import { createContractEnv } from '../src/rl/contractEnv.js';
import { ENV_DEFAULTS } from '../src/rl/defaults.js';
import { OBSERVATION_SIZE } from '../src/rl/obsBuilder.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

/** The trained catalog policies that have fixtures from python/parity_fixture.py. */
const POLICY_IDS = ['e3b-combes', 'imitation-dagger2'];
const SAMPLES = 1000;
const ACTION_SIZE = 2;
const SAMPLE_TOLERANCE = 1e-4;
// The closed loop feeds each decision's tiny float difference back through the physics, so it grows over 500 decisions.
// Measured: e3b-combes peak action error 1.6e-4 and progress drift 2.6 mm; imitation-dagger2 3.1e-3 (a braking zone) and 2.2 mm.
const ACTION_TOLERANCE = 1e-2;
const PROGRESS_TOLERANCE_M = 1e-2;

const maxError = (actual, expected) => Math.max(...actual.map((a, i) => Math.abs(a - expected[i])));

async function loadCatalogPolicy(id) {
  return loadPolicy(await readFile(new URL(`../public/${POLICY_CATALOG[id].file}`, import.meta.url)));
}

for (const POLICY_ID of POLICY_IDS) {
test(`${POLICY_ID}: WASM deterministic actions match 1,000 SB3 predictions`, async (t) => {
  const policy = await loadCatalogPolicy(POLICY_ID);
  t.after(() => policy.dispose());
  const bytes = await readFile(new URL(`./fixtures/${POLICY_ID}.f32`, import.meta.url));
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

test(`${POLICY_ID}: the closed loop from recorded starts matches the SB3 rollout`, async (t) => {
  const policy = await loadCatalogPolicy(POLICY_ID);
  t.after(() => policy.dispose());
  const rollout = JSON.parse(await readFile(new URL(`./fixtures/${POLICY_ID}-rollout.json`, import.meta.url), 'utf8'));
  const env = await createContractEnv({
    scene: await loadCollisionScene(), car: ENV_DEFAULTS.car, seed: 0, timeLimitS: ENV_DEFAULTS.timeLimitS,
    noProgressWindowS: ENV_DEFAULTS.noProgressWindowS, noProgressMetres: ENV_DEFAULTS.noProgressMetres,
  });
  t.after(env.dispose);
  let episode = -1;
  let obs;
  let peakAction = 0;
  let peakProgress = 0;
  let firstMismatch;
  for (const [index, expected] of rollout.steps.entries()) {
    if (expected.episode !== episode) {
      episode = expected.episode;
      obs = env.reset(rollout.starts[episode]).obs;
    }
    const action = await policy.predict(obs);
    const row = env.step(action);
    const error = maxError(action, expected.action);
    const drift = Math.abs(row.info.sMax - expected.progress);
    peakAction = Math.max(peakAction, error);
    peakProgress = Math.max(peakProgress, drift);
    if (error > ACTION_TOLERANCE || row.info.termination !== expected.reason) firstMismatch ??= index + 1;
    obs = row.obs;
  }
  t.diagnostic(JSON.stringify({ decisions: rollout.steps.length, episodes: rollout.starts.length, peakAction, peakProgress }));
  assert.equal(firstMismatch, undefined, `Action or termination mismatch at decision ${firstMismatch}`);
  assert.ok(peakProgress <= PROGRESS_TOLERANCE_M, `Maximum drift ${peakProgress} m`);
});
}
