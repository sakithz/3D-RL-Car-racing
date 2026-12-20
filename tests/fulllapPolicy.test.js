/**
 * fulllap-rl-v1: the frozen full-lap PPO policy, integrated behind the browser policy catalog.
 *
 * Checks the catalog/default configuration, raw-observation ONNX vs SB3 parity (1,000 samples,
 * <= 1e-5), and game observation builder vs contract sim parity on 200 identical car states.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../src/config.js';
import { loadPolicy } from '../src/ai/policyRunner.js';
import {
  DEFAULT_POLICY_ID,
  POLICY_CATALOG,
  policyIdFrom,
  policyUrl,
} from '../src/ai/policyCatalog.js';
import { AI_CONDITIONS, AI_RUN_PROFILE } from '../src/car/aiProfile.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createContractEnv } from '../src/rl/contractEnv.js';
import { ENV_DEFAULTS } from '../src/rl/defaults.js';
import { OBSERVATION_SIZE } from '../src/rl/obsBuilder.js';
import { createPolicyControls, TICKS_PER_DECISION } from '../src/rl/policyControls.js';
import { createLapSource, progressSample } from '../src/rl/progress.js';
import { createStartPlacer } from '../src/rl/startPose.js';
import { readState } from '../src/rl/state.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const POLICY_ID = 'fulllap-rl-v1';
const SAMPLES = 1000;
const ACTION_SIZE = 2;
const SAMPLE_TOLERANCE = 1e-5;
const OBSERVATION_TOLERANCE = 1e-5;
const DECISIONS = 200;
const DT = PHYSICS.timeStepSeconds;
const START = Object.freeze({ startS: 0, lateralOffset: 0, headingOffset: 0, speed: 0 });
const SEED = 1;

await R.init();

const maxError = (actual, expected) => Math.max(...actual.map((value, index) => Math.abs(value - expected[index])));
const loadCatalogPolicy = async () => loadPolicy(
  await readFile(new URL(`../public/${POLICY_CATALOG[POLICY_ID].file}`, import.meta.url)),
);

test('fulllap-rl-v1 is the default catalog policy while the demo stays available', () => {
  assert.equal(DEFAULT_POLICY_ID, POLICY_ID);
  assert.equal(POLICY_CATALOG.demo.file, 'policy.onnx');
  assert.equal(policyIdFrom('?policy=fulllap-rl-v1'), POLICY_ID);
  assert.equal(policyUrl('/', POLICY_ID), '/policies/fulllap-rl-v1.onnx');
  assert.deepEqual(POLICY_CATALOG[POLICY_ID], {
    label: 'Full-lap RL v1 · full lap',
    file: 'policies/fulllap-rl-v1.onnx',
    segment: 'lap',
  });
  assert.equal(PHYSICS.timeStepSeconds, 1 / 60);
  assert.equal(TICKS_PER_DECISION, 4);
});

test('fulllap-rl-v1 ONNX matches 1,000 raw SB3 observations within 1e-5', async (t) => {
  const policy = await loadCatalogPolicy();
  t.after(() => policy.dispose());
  const bytes = await readFile(new URL('./fixtures/fulllap-rl-v1.f32', import.meta.url));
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
  t.diagnostic(`Maximum raw-action error ${peak}`);
});

test('game observation builder matches the contract sim on 200 identical car states within 1e-5', async (t) => {
  const policy = await loadCatalogPolicy();
  t.after(() => policy.dispose());
  const scene = await loadCollisionScene();

  const headless = await createContractEnv({
    scene,
    car: ENV_DEFAULTS.car,
    seed: SEED,
    timeLimitS: 400,
    noProgressWindowS: ENV_DEFAULTS.noProgressWindowS,
    noProgressMetres: ENV_DEFAULTS.noProgressMetres,
    noProgressIsFailure: false,
  });
  t.after(() => headless.dispose());
  let headlessObs = headless.reset(START).obs;

  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = DT;
  t.after(() => world.free());
  const spawn = addSpa(world, scene, { lamps: AI_RUN_PROFILE.lamps });
  const physics = createDrivingPhysics(world, 'porsche', spawn, { ...AI_RUN_PROFILE, ...AI_CONDITIONS, seed: SEED });
  physics.restart(createStartPlacer(world, spawn.groundSurfaces)(START), SEED);
  const liveProgress = createLapSource();
  liveProgress.reset(START.startS, progressSample(physics.car.body, 0));
  const liveControls = createPolicyControls();
  liveControls.reset();
  let simTime = 0;
  let liveState = readState(physics, { simTime, progressM: 0, terminated: false, truncated: false, reason: null });
  let liveObs = liveControls.observe(liveState, liveProgress.info);

  let peak = maxError(liveObs, headlessObs);
  assert.ok(peak <= OBSERVATION_TOLERANCE, `Initial observation differs: ${peak}`);
  for (let decision = 1; decision <= DECISIONS; decision++) {
    const action = await policy.predict(headlessObs);
    const row = headless.step(action);
    assert.equal(row.terminated, false, `sim terminated at decision ${decision}`);
    assert.equal(row.truncated, false, `sim truncated at decision ${decision}`);

    const controls = liveControls.apply(liveState, action);
    for (let tick = 0; tick < TICKS_PER_DECISION; tick++) {
      physics.step(controls);
      liveProgress.getProgress(progressSample(physics.car.body, DT));
      simTime += DT;
    }
    liveState = readState(physics, {
      simTime,
      progressM: liveProgress.info.sMax,
      terminated: false,
      truncated: false,
      reason: null,
    });
    liveObs = liveControls.observe(liveState, liveProgress.info);
    const error = maxError(liveObs, row.obs);
    peak = Math.max(peak, error);
    assert.ok(error <= OBSERVATION_TOLERANCE, `Decision ${decision}: observation error ${error}`);
    headlessObs = row.obs;
  }
  t.diagnostic(JSON.stringify({
    decisions: DECISIONS,
    peakObservationError: peak,
    progressM: liveProgress.info.sMax,
  }));
});
