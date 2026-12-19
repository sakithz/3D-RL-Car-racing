import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../src/config.js';
import { AI_CONDITIONS, AI_RUN_PROFILE } from '../src/car/aiProfile.js';
import { loadPolicy } from '../src/ai/policyRunner.js';
import { createDriveClock } from '../src/ai/driveClock.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createEnv } from '../src/rl/env.js';
import { createLapSource, progressSample } from '../src/rl/progress.js';
import { createPolicyControls, TICKS_PER_DECISION } from '../src/rl/policyControls.js';
import { createStartPlacer } from '../src/rl/startPose.js';
import { readState, yawOf } from '../src/rl/state.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

await R.init();
const scene = await loadCollisionScene();
const episodes = JSON.parse(gunzipSync(await readFile(new URL('./fixtures/decisions.json.gz', import.meta.url))).toString());
const episode = episodes.find((entry) => entry.id === 'bot1');
const start = episode.startOptions;
const SEED = 1;
const DECISIONS = 200;
const dt = PHYSICS.timeStepSeconds;

function stateSample(state) {
  return {
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt,
  };
}

function firstActionDifference(live, headless) {
  assert.equal(live.length, headless.length);
  for (let decision = 0; decision < live.length; decision++) {
    for (let k = 0; k < 2; k++) {
      if (Math.abs(live[decision][k] - headless[decision][k]) > 1e-9) {
        return { decision: decision + 1, component: k, live: live[decision], headless: headless[decision] };
      }
    }
  }
  return null;
}

test('live AI drive with assists off matches the headless env for 200 decisions on a recorded start', async (t) => {
  const policy = await loadPolicy(await readFile(new URL('../public/policy.onnx', import.meta.url)));
  t.after(() => policy.dispose());

  const headless = await createEnv({ scene, seed: SEED });
  t.after(() => headless.dispose());
  const headlessProgress = createLapSource();
  let state = headless.reset(start);
  headlessProgress.reset(start.startS, {
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt: 0,
  });
  const headlessControls = createPolicyControls();
  headlessControls.reset();
  const headlessActions = [];
  const headlessProgressM = [];
  for (let decision = 0; decision < DECISIONS; decision++) {
    const obs = headlessControls.observe(state, headlessProgress.info);
    const action = await policy.predict(obs);
    headlessActions.push([...action]);
    const controls = headlessControls.apply(state, action);
    for (let tick = 0; tick < TICKS_PER_DECISION; tick++) {
      state = headless.step(controls);
      assert.equal(state.terminated, false, `headless terminated at decision ${decision + 1}`);
      assert.equal(state.truncated, false, `headless truncated at decision ${decision + 1}`);
      headlessProgress.getProgress(stateSample(state));
    }
    headlessProgressM.push(headlessProgress.info.sMax);
  }

  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = dt;
  t.after(() => world.free());
  const spawn = addSpa(world, scene, { lamps: AI_RUN_PROFILE.lamps });
  const physics = createDrivingPhysics(world, 'porsche', spawn, { ...AI_RUN_PROFILE, ...AI_CONDITIONS, seed: SEED });
  const pose = createStartPlacer(world, spawn.groundSurfaces)(start);
  physics.restart(pose, SEED);
  const heading = yawOf(physics.car.body.rotation());
  physics.car.body.setLinvel({ x: start.speed * Math.sin(heading), y: 0, z: start.speed * Math.cos(heading) }, true);
  const liveProgress = createLapSource();
  liveProgress.reset(start.startS, progressSample(physics.car.body, 0));
  let simTime = 0;
  let result = null;
  const liveActions = [];
  const clock = createDriveClock({
    sample: () => ({
      state: readState(physics, { simTime, progressM: liveProgress.info.sMax }),
      progress: liveProgress.info,
    }),
    tick(input) {
      result = physics.step(input ?? { steering: 0, throttle: 0, brake: 0 });
      liveProgress.getProgress(progressSample(physics.car.body, dt));
      simTime += dt;
    },
    onError: (error) => { throw error; },
  });
  clock.setPolicy({
    async predict(obs) {
      const action = await policy.predict(obs);
      liveActions.push([...action]);
      return action;
    },
  });
  for (let decision = 0; decision < DECISIONS; decision++) {
    await clock.advance(TICKS_PER_DECISION * dt, false);
    assert.equal(liveActions.length, decision + 1, `live decision ${decision + 1} ran`);
    assert.equal(result, 'advanced', `live drive ended at decision ${decision + 1} with ${result}`);
    assert.ok(
      Math.abs(liveProgress.info.sMax - headlessProgressM[decision]) <= 1e-9,
      `progress differs at decision ${decision + 1}`,
    );
  }

  const difference = firstActionDifference(liveActions, headlessActions);
  assert.equal(difference, null, `live and headless actions differ: ${JSON.stringify(difference)}`);
  assert.equal(liveActions.length, DECISIONS);
  assert.equal(headlessActions.length, DECISIONS);
  assert.equal(physics.recoveryCount, 0, 'no recoveries on this recorded start');
  assert.equal(physics.autoBrakeCount, 0, 'no auto-brake without assists');
});
