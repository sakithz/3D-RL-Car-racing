/** Run on the two implementations under comparison before replacing either. */
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { loadCollisionScene } from '../tests/helpers/loadCollisionScene.js';
import { createEnv } from '../src/rl/env.js';
import { createContractEnv, CONTRACT_ENV_CONFIG } from '../src/rl/contractEnv.js';
import { createPolicyEnv } from '../src/rl/policyEnv.js';
import { createActionMapper } from '../src/rl/actionMapper.js';
import { pointAt } from '../src/track/centreline.js';
import { createEpisodeRecorder } from '../src/debug/episodeReplay.js';
import cars from '../assets/processed/car-measurements.json' with { type: 'json' };
import { createPurePursuit, LAP_BOT } from './lib/purePursuit.js';

const seed = 42;
const starts = [0, 150, 189, 630, 1108, 1510, 1900, 2130, 2320, 2670,
  3000, 3360, 3700, 4150, 4520, 4850, 5260, 5600, 6000, 6410];
const target = 16;
const pursuit = createPurePursuit({ pointAt }, { wheelbaseM: cars.porsche.wheelbase, config: LAP_BOT });
let rng = seed;
function noise() {
  rng = (Math.imul(1664525, rng) + 1013904223) >>> 0;
  return rng / 2 ** 31 - 1;
}
const settings = { scene: await loadCollisionScene(), seed };
const driver = await createEnv(settings);
const tick = await createPolicyEnv(settings);
const contract = await createContractEnv(settings);
const episodes = [];
const changes = ['episode,step,tickReason,contractReason,tickReward,contractReward,tickSMax,contractSMax,maxObsDiff,tickTime,contractTime'];
const results = ['episode,startS,decisions,tickReason,contractReason,differences,tickReturn,contractReturn'];

function record(kind, i) {
  const bot = kind === 'bot';
  const startOptions = { startS: starts[i], speed: bot ? target : 25 };
  const recorder = createEpisodeRecorder({ startOptions });
  const mapper = createActionMapper();
  let state = driver.reset(startOptions);
  const bias = (i % 2 ? -1 : 1) * (i === 2 ? 0 : 0.45);
  for (;;) {
    const controls = pursuit({ ...state.position, headingRad: state.yaw, speed: state.localVelocity.forward,
      s: driver.progressInfo.s }, target);
    const action = bot ? [controls.steering, controls.throttle - controls.brake]
      : [bias + 0.5 * noise(), 0.8 + 0.2 * noise()];
    recorder.record(action);
    state = driver.stepMany(mapper.map(action, { forwardSpeedMps: state.localVelocity.forward }),
      CONTRACT_ENV_CONFIG.decisionTicks).state;
    if (state.terminated || state.truncated || state.wallHit || state.flipped ||
        Math.abs(driver.progressInfo.lateralOffset) > 30) break;
  }
  return recorder.toJSON();
}

function compare(episode) {
  const { id, actions, startOptions } = episode;
  tick.reset(startOptions);
  contract.reset(startOptions);
  let a, b, count = 0, totalA = 0, totalB = 0;
  for (const [i, action] of actions.entries()) {
    const left = a?.info.termination ? null : tick.step(action);
    const right = b?.info.termination ? null : contract.step(action);
    a = left ?? a;
    b = right ?? b;
    totalA += left?.reward ?? 0;
    totalB += right?.reward ?? 0;
    const delta = left && right ? Math.max(...a.obs.map((x, j) => Math.abs(x - b.obs[j]))) : null;
    if (!left || !right || delta || a.reward !== b.reward || a.info.sMax !== b.info.sMax ||
        a.info.termination !== b.info.termination || a.terminated !== b.terminated || a.truncated !== b.truncated ||
        a.info.progress !== b.info.progress || Math.abs(a.info.lapTime - b.info.lapTime) > 1e-9) {
      count++;
      changes.push([id, i + 1, left ? a.info.termination : 'ended', right ? b.info.termination : 'ended',
        left?.reward, right?.reward, left?.info.sMax, right?.info.sMax, delta, left?.info.lapTime, right?.info.lapTime].join(','));
    }
    if (a.info.termination && b.info.termination) {
      actions.length = i + 1;
      break;
    }
  }
  results.push([id, startOptions.startS, actions.length, a.info.termination, b.info.termination, count, totalA, totalB].join(','));
}

for (const kind of ['bot', 'bias']) {
  for (const i of starts.keys()) {
    const episode = { id: kind + (i + 1), ...record(kind, i) };
    compare(episode);
    episodes.push(episode);
  }
}
for (const env of [driver, contract, tick]) env.dispose();
await writeFile('tests/fixtures/decisions.json.gz', gzipSync(JSON.stringify(episodes)));
await writeFile('docs/experiments/divergences.csv', changes.join('\n') + '\n');
await writeFile('docs/experiments/episodes.csv', results.join('\n') + '\n');
console.log(results.join('\n'));
