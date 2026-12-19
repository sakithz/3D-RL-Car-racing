/**
 * Tests through the bridge worker (src/rl/worker.js, the real simulator): what Python sees must be
 * what the contract says. The reference is the contract wired by hand in tests/helpers/directContract.js.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { REWARD_CONFIG } from '../src/rl/reward.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';
import { createBotChooser, runDirect, viaJson } from './helpers/directContract.js';
import { runWorker } from './helpers/workerRun.js';

const scene = await loadCollisionScene();

/** One environment, no auto-reset, so the finished episode is the last reply. */
const SINGLE = Object.freeze({ nEnvs: 1, autoReset: false, seed: 0 });
const LINE_START = Object.freeze({ startS: 0, lateralOffset: 0, headingOffset: 0, speed: 0 });
const CRASH_REASONS = ['left-road', 'wall', 'flipped', 'wrong-way'];
/** Observation indices from docs/rl-contract.md. */
const OBS = Object.freeze({ lateralSpeed: 1, yawRate: 2, steeringAngle: 3, lastSteer: 4, lateralOffsetRatio: 6, headingErrorSin: 7 });
/** The bot episode: from the start line, at this target speed, for at most this many decisions. */
const BOT_RUN = Object.freeze({ start: LINE_START, maxDecisions: 400 });
/** Full throttle on the Kemmel side of the lap covers several hundred metres before the first bend. */
const LONG_STRAIGHT = Object.freeze({ start: { ...LINE_START, startS: 1500 }, decisions: 600, minProgressM: 500 });
/** The sign check: a standing start on the straight after La Source, held for one second. */
const SIGN_RUN = Object.freeze({ start: { startS: 390, lateralOffset: 0, headingOffset: 0, speed: 0 }, decisions: 15, throttleBrake: 1 });

/** Sends the actions to a fresh worker and returns the first observation and one reply per action. */
function throughWorker(config, start, actions) {
  const messages = [{ type: 'hello' }, { type: 'reset', options: [start] }, ...actions.map((a) => ({ type: 'step', actions: [a] })), { type: 'close' }];
  const { status, stderr, replies } = runWorker(config, messages);
  assert.equal(status, 0, stderr);
  const [, reset, ...rest] = replies;
  const steps = [];
  for (const reply of rest) {
    if (reply.type === 'error') {
      // Without auto-reset a step after the end of the episode is refused, and nothing else is.
      const finished = steps.at(-1)?.terminated[0] || steps.at(-1)?.truncated[0];
      assert.ok(finished && /reset before step/.test(reply.message), JSON.stringify(reply));
      break;
    }
    steps.push(reply);
  }
  return { firstObs: reset.obs[0], steps };
}

const summarise = (reply) => ({
  obs: reply.obs[0], reward: reply.reward[0], terminated: reply.terminated[0], truncated: reply.truncated[0],
  termination: reply.info[0].termination, progress: reply.info[0].progress, sMax: reply.info[0].sMax, laps: reply.info[0].laps,
});

const botEpisode = await runDirect({ scene, start: BOT_RUN.start, choose: createBotChooser(), maxDecisions: BOT_RUN.maxDecisions });
const botActions = botEpisode.records.map((r) => r.action);
const bridgeBot = throughWorker(SINGLE, BOT_RUN.start, botActions);

test('parity: the lap bot\'s actions through the bridge give exactly the observations, rewards and termination of the contract run directly in Node', () => {
  assert.ok(botActions.length > 100, `the bot episode is long enough to mean something (${botActions.length} decisions)`);
  assert.deepEqual(bridgeBot.firstObs, viaJson(botEpisode.firstObs));
  assert.equal(bridgeBot.steps.length, botEpisode.records.length);
  for (const [i, record] of botEpisode.records.entries()) {
    const expected = viaJson({ obs: record.obs, reward: record.reward, terminated: record.terminated, truncated: record.truncated, termination: record.termination, progress: record.progress, sMax: record.sMax, laps: record.laps });
    assert.deepEqual(summarise(bridgeBot.steps[i]), expected, `decision ${i}`);
  }
});

test('the sum of the rewards on the bot episode is the configured terms added up by hand', () => {
  const rewards = bridgeBot.steps.map((reply) => reply.reward[0]);
  const infos = bridgeBot.steps.map((reply) => reply.info[0]);
  const n = rewards.length;
  const gained = infos.reduce((sum, info) => sum + info.progress, 0);
  let steerChange = 0;
  let previousSteer = 0;
  for (const [steer] of botActions) {
    steerChange += Math.abs(steer - previousSteer);
    previousSteer = steer;
  }
  const last = infos.at(-1);
  const crashed = CRASH_REASONS.includes(last.termination);
  const terms = {
    progress: REWARD_CONFIG.progressScale * gained,
    time: -REWARD_CONFIG.timePenaltyPerDecision * n,
    steering: -REWARD_CONFIG.steerChangePenalty * steerChange,
    laps: REWARD_CONFIG.lapBonus * last.laps,
    crash: crashed ? -REWARD_CONFIG.crashPenalty : 0,
  };
  const byHand = Object.values(terms).reduce((a, b) => a + b, 0);
  const total = rewards.reduce((a, b) => a + b, 0);
  console.log(`bot episode, ${n} decisions, ended by ${last.termination}\n` +
    `  progress  0.01 x ${gained.toFixed(4)} m           = ${terms.progress.toFixed(6)}\n` +
    `  time     -0.001 x ${n} decisions        = ${terms.time.toFixed(6)}\n` +
    `  steering -0.005 x ${steerChange.toFixed(4)} steer change = ${terms.steering.toFixed(6)}\n` +
    `  laps      5 x ${last.laps}                       = ${terms.laps.toFixed(6)}\n` +
    `  crash                                = ${terms.crash.toFixed(6)}\n` +
    `  by hand ${byHand.toFixed(9)}   sum of the bridge's rewards ${total.toFixed(9)}`);
  assert.ok(Math.abs(total - byHand) < 1e-9, `${total} vs ${byHand}`);
  assert.equal(last.sMax, gained, 'sMax is the progress added up');
});

test('always full throttle covers several hundred metres and ends in a crash, not by timing out', () => {
  const { start, decisions, minProgressM } = LONG_STRAIGHT;
  const { steps } = throughWorker(SINGLE, start, Array(decisions).fill([0, 1]));
  const last = summarise(steps.at(-1));
  assert.ok(last.sMax > minProgressM, `covered ${last.sMax} m`);
  assert.ok(CRASH_REASONS.includes(last.termination), `ended by ${last.termination}`);
  assert.equal(last.terminated, true);
  assert.equal(last.truncated, false);
});

test('driving into the wall ends the episode with "wall" and the crash penalty', () => {
  const { steps } = throughWorker(SINGLE, LINE_START, Array(200).fill([0, 1]));
  const last = summarise(steps.at(-1));
  assert.equal(last.termination, 'wall');
  assert.equal(last.terminated, true);
  assert.equal(last.truncated, false);
  const rest = REWARD_CONFIG.progressScale * last.progress - REWARD_CONFIG.timePenaltyPerDecision;
  assert.ok(Math.abs(last.reward - (rest - REWARD_CONFIG.crashPenalty)) < 1e-9, `reward ${last.reward}`);
  for (const step of steps.slice(0, -1)) assert.ok(step.reward[0] > -1, 'no crash penalty before the crash');
});

test('a reward override in the worker settings changes the crash penalty and nothing else', () => {
  const override = 2;
  const actions = Array(200).fill([0, 1]);
  const base = throughWorker(SINGLE, LINE_START, actions).steps.at(-1).reward[0];
  const changed = throughWorker({ ...SINGLE, reward: { crashPenalty: override } }, LINE_START, actions).steps.at(-1).reward[0];
  assert.ok(Math.abs((changed - base) - (REWARD_CONFIG.crashPenalty - override)) < 1e-9, `${base} vs ${changed}`);
});

test('steering right gives the contract signs in every signed observation element, and left the opposite', () => {
  const { start, decisions, throttleBrake } = SIGN_RUN;
  const lastObs = (steer) => throughWorker(SINGLE, start, Array(decisions).fill([steer, throttleBrake])).steps.at(-1).obs[0];
  const right = lastObs(1);
  const left = lastObs(-1);
  assert.ok(right[OBS.lateralSpeed] > 0, 'lateral speed is right-positive');
  assert.ok(right[OBS.yawRate] > 0, 'yaw rate is right-positive');
  assert.ok(right[OBS.steeringAngle] > 0, 'steering angle is right-positive');
  assert.equal(right[OBS.lastSteer], 1, 'last steer is the action sent');
  assert.ok(right[OBS.lateralOffsetRatio] < 0, 'lateral offset is left-positive, so right is negative');
  assert.ok(right[OBS.headingErrorSin] < 0, 'heading error is left-positive, so right is negative');
  for (const index of Object.values(OBS)) assert.ok(Math.sign(left[index]) === -Math.sign(right[index]), `element ${index}: ${left[index]} vs ${right[index]}`);
});

test('the step info reports the forward speed in m/s, which the training logs use for stalls', () => {
  const start = { startS: 1500, lateralOffset: 0, headingOffset: 0, speed: 20 };
  const { replies } = runWorker({ nEnvs: 1, autoReset: false, start: { mode: 'fixed' } }, [
    { type: 'hello' }, { type: 'reset', options: [start] }, { type: 'step', actions: [[0, 0.3]] }, { type: 'close' },
  ]);
  const [, reset, step] = replies;
  assert.ok(Math.abs(reset.info[0].speedMps - 20) < 0.5, `reset speed ${reset.info[0].speedMps}`);
  assert.ok(Math.abs(step.info[0].speedMps - step.obs[0][0] * 80) < 1e-6, 'the info speed is observation 0 times its 80 m/s scale');
});
