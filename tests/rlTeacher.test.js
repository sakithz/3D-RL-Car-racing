/**
 * The teacher option: with a teacher every state is labelled with the speed-profile bot's action. Driving the car
 * with those labels must give the bot's clean driving, and the worker reports the label of the first state of
 * the next episode when it resets by itself, so a recorder never misses one.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createContractEnv } from '../src/rl/contractEnv.js';
import { parseWorkerConfig } from '../src/rl/workerConfig.js';
import { createReferenceTeacher } from '../tools/lib/referenceTeacher.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';
import { runWorker } from './helpers/workerRun.js';

const scene = await loadCollisionScene();
const START = { startS: 1500, lateralOffset: 0, headingOffset: 0, speed: 20 };
const DECISIONS = 200;
const MIN_PROGRESS_M = 200;
const EPISODE_LIMIT_S = 1;
const STEPS_PAST_LIMIT = 20;

test('the teacher label is off by default and the worker setting must be a boolean', () => {
  assert.equal(parseWorkerConfig({}).teacher, false);
  assert.throws(() => parseWorkerConfig({ teacher: 1 }), TypeError);
  const { replies } = runWorker({ nEnvs: 1, autoReset: false, start: { mode: 'fixed' } }, [
    { type: 'hello' }, { type: 'reset', options: [START] }, { type: 'step', actions: [[0, 0]] }, { type: 'close' },
  ]);
  assert.equal(replies[1].info[0].teacherAction, undefined);
  assert.equal(replies[2].info[0].teacherAction, undefined);
});

test('driving with the labels keeps the car on the road and moves it along the track', async () => {
  const env = await createContractEnv({ scene, car: 'porsche', seed: 0, timeLimitS: 120, noProgressWindowS: 5,
    noProgressMetres: 1, teacher: createReferenceTeacher({ car: 'porsche' }) });
  try {
    let { info } = env.reset(START);
    for (let decision = 0; decision < DECISIONS; decision += 1) {
      assert.equal(info.teacherAction.length, 2);
      assert.ok(info.teacherAction.every((value) => Number.isFinite(value) && Math.abs(value) <= 1));
      const row = env.step(info.teacherAction);
      assert.equal(row.terminated, false, `terminated at decision ${decision}: ${row.info.termination}`);
      info = row.info;
    }
    assert.ok(info.sMax > MIN_PROGRESS_M, `progress ${info.sMax} m`);
  } finally {
    env.dispose();
  }
});

test('an auto-reset reports the label of the next episode first state', () => {
  const steps = Array(STEPS_PAST_LIMIT * 15).fill({ type: 'step', actions: [[0, 0.3]] });
  const { replies } = runWorker({ nEnvs: 1, autoReset: true, teacher: true, timeLimitS: EPISODE_LIMIT_S,
    start: { mode: 'segment', segmentName: 'kemmel' } }, [{ type: 'hello' }, { type: 'reset' }, ...steps, { type: 'close' }]);
  const done = replies.filter((r) => r.type === 'step').find((r) => r.terminated[0] || r.truncated[0]);
  assert.ok(done, 'an episode ended');
  assert.equal(done.info[0].nextTeacherAction.length, 2);
  assert.equal(done.info[0].teacherAction.length, 2);
});
