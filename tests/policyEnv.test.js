/**
 * The recorded decisions must give identical results through the canonical contract path
 * (src/rl/contractEnv.js) and its demo/parity adapter (src/rl/policyEnv.js).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import { createContractEnv } from '../src/rl/contractEnv.js';
import { createPolicyEnv } from '../src/rl/policyEnv.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const SEED = 42;
const TOLERANCE = 1e-12;
let episodes;
let scene;
let canonical;
let adapter;

before(async () => {
  episodes = JSON.parse(gunzipSync(await readFile(new URL('./fixtures/decisions.json.gz', import.meta.url))));
  scene = await loadCollisionScene();
  canonical = await createContractEnv({ scene, seed: SEED });
  adapter = await createPolicyEnv({ scene, seed: SEED });
});

after(() => {
  canonical?.dispose();
  adapter?.dispose();
});

function maxDifference(a, b) {
  assert.equal(a.length, b.length);
  let peak = 0;
  for (let i = 0; i < a.length; i++) {
    assert.ok(Number.isFinite(a[i]) && Number.isFinite(b[i]), `non-finite observation at ${i}`);
    peak = Math.max(peak, Math.abs(a[i] - b[i]));
  }
  return peak;
}

test('recorded decisions match on both environment paths', () => {
  let decisions = 0;
  let peakObs = 0;
  let peakReward = 0;
  for (const episode of episodes) {
    const canonicalFirst = canonical.reset(episode.startOptions);
    const adapterFirst = adapter.reset(episode.startOptions);
    peakObs = Math.max(peakObs, maxDifference(canonicalFirst.obs, adapterFirst));
    for (const [index, action] of episode.actions.entries()) {
      const a = canonical.step(action);
      const b = adapter.step(action);
      decisions += 1;
      peakObs = Math.max(peakObs, maxDifference(a.obs, b.obs));
      peakReward = Math.max(peakReward, Math.abs(a.reward - b.reward));
      assert.equal(a.terminated, b.terminated, `${episode.id} decision ${index + 1}: terminated`);
      assert.equal(a.truncated, b.truncated, `${episode.id} decision ${index + 1}: truncated`);
      assert.equal(a.info.termination, b.info.termination, `${episode.id} decision ${index + 1}: termination`);
      assert.equal(b.info.reason, b.info.termination, `${episode.id} decision ${index + 1}: legacy reason`);
      assert.equal(b.info.progressM, b.info.sMax, `${episode.id} decision ${index + 1}: legacy progressM`);
      for (const key of ['progress', 'sMax', 'laps', 'lapTime']) {
        const delta = Math.abs(a.info[key] - b.info[key]);
        if (key === 'laps') assert.equal(a.info[key], b.info[key], `${episode.id} decision ${index + 1}: ${key}`);
        else assert.ok(delta <= TOLERANCE, `${episode.id} decision ${index + 1}: ${key} differs by ${delta}`);
      }
      if (a.terminated || a.truncated) break;
      assert.ok(!b.terminated && !b.truncated, `${episode.id} decision ${index + 1}: adapter ended early`);
    }
  }
  assert.ok(decisions > 0);
  assert.ok(peakObs <= TOLERANCE);
  assert.ok(peakReward <= TOLERANCE);
});
