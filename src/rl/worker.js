/**
 * Bridge worker: runs several training environments and talks to Python in newline-delimited JSON
 * over stdin and stdout (docs/rl-contract.md, "Bridge protocol"). Diagnostics go to stderr.
 *
 *   node src/rl/worker.js '<json settings>'     settings: see src/rl/workerConfig.js
 *
 * Observations, rewards, terminated, truncated and info.termination are all computed here, by
 * createContractEnv. Python only sends actions and reads the results.
 */
import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { ASSET_PATHS } from '../config.js';
import { halfWidthsAt, lapLength } from '../track/centreline.js';
import { ACTION_HIGH, ACTION_LOW, ACTION_SIZE, createContractEnv } from './contractEnv.js';
import { OBSERVATION_HIGH, OBSERVATION_LOW, OBSERVATION_SIZE } from './obsBuilder.js';
import { RESET_DEFAULTS } from './defaults.js';
import { createStartSampler } from './startSampler.js';
import { createStubEnv } from './stub.js';
import { createWorkerEnvs } from './workerEnvs.js';
import { parseWorkerConfig } from './workerConfig.js';

// Anything that prints to stdout by accident would corrupt the protocol, so send it to stderr.
console.log = console.info = console.debug = console.error;

/** The reset options Python may send: the pose of a start, and optionally where this episode ends as a success, m. */
const SEGMENT_END_KEY = 'segmentEndS';
const RESET_KEYS = [...Object.keys(RESET_DEFAULTS), SEGMENT_END_KEY];
/** The info of a fresh episode, as the contract's reset reply has it. */
const FRESH_INFO = Object.freeze({ termination: null, progress: 0, sMax: 0, laps: 0, lapTime: 0 });
const slots = [];
let envs = null;
let config;
let needsReset = true;

function validate(condition, message) {
  if (!condition) throw new Error(message);
}

async function loadScene() {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const bytes = await readFile(ASSET_PATHS.processedCollision);
  return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')).scene;
}

/**
 * The demo/parity view (src/rl/policyEnv.js) in the interface of createContractEnv.
 * It is a thin adapter over createContractEnv; its info also carries the legacy keys
 * (progressM, simTime, reason, lap).
 */
async function createPolicyBackend(settings) {
  const { createPolicyEnv } = await import('./policyEnv.js');
  const env = await createPolicyEnv(settings);
  return {
    reset: (options, seed) => ({ obs: env.reset(seed === undefined ? options : { ...options, seed }), info: { ...FRESH_INFO } }),
    step: (action) => env.step(action),
    dispose: env.dispose,
  };
}

function dispose() {
  const pool = envs;
  envs = null;
  slots.splice(0);
  pool?.dispose();
}

/** Restarts a failed slot, then throws an error naming the slot and the original failure. */
async function failSlot(index, error) {
  needsReset = true;
  try {
    await envs.restart(index);
  } catch (restartError) {
    throw new Error(`Environment ${index} failed: ${error.message} (restart failed: ${restartError.message})`, { cause: error });
  }
  throw new Error(`Environment ${index} failed and was restarted: ${error.message}`, { cause: error });
}

async function hello() {
  if (!slots.length) {
    const scene = config.backend === 'stub' ? undefined : await loadScene();
    const makers = { real: createContractEnv, policy: createPolicyBackend, stub: createStubEnv };
    const teacher = config.teacher ? (await import('../../tools/lib/referenceTeacher.js')).createReferenceTeacher({ car: config.car }) : null;
    try {
      envs = createWorkerEnvs({
        count: config.nEnvs,
        settingsFor: (index) => ({
          scene,
          car: config.car,
          seed: config.seed + index,
          timeLimitS: config.timeLimitS,
          noProgressWindowS: config.noProgressWindowS,
          noProgressMetres: config.noProgressMetres,
          noProgressIsFailure: config.noProgressIsFailure,
          teacher,
          rewardConfig: config.reward,
          // The end used when a reset gives explicit options. A start drawn from the sampler carries its own.
          segmentEndS: config.start.mode === 'segment' ? config.start.segment.toS : null,
        }),
        create: (settings) => makers[config.backend](settings),
        onDisposeError: (error) => console.error(`Disposing a worker environment failed: ${error.message}`),
      });
      await envs.createAll();
      for (let i = 0; i < config.nEnvs; i++) {
        const sampler = createStartSampler({ config: config.start, lapLength, halfWidthsAt });
        sampler.seed(config.seed + i);
        slots.push({ sampler, start: null, finished: false });
      }
    } catch (error) {
      dispose();
      throw error;
    }
  }
  return {
    type: 'ready',
    nEnvs: config.nEnvs,
    obsSize: OBSERVATION_SIZE,
    actionSize: ACTION_SIZE,
    obsLow: [...OBSERVATION_LOW],
    obsHigh: [...OBSERVATION_HIGH],
    actionLow: [...ACTION_LOW],
    actionHigh: [...ACTION_HIGH],
    lapLength,
  };
}

function perEnv(name, value) {
  if (value === undefined || value === null) return Array(slots.length).fill(null);
  validate(Array.isArray(value) && value.length === slots.length, `${name} must have one entry per environment (${slots.length})`);
  return value;
}

/** Explicit reset options from Python, or null to draw them from the start sampler. */
function explicitStart(options) {
  if (options === null || options === undefined) return null;
  validate(typeof options === 'object' && !Array.isArray(options), 'A reset option entry must be an object');
  const keys = Object.keys(options);
  if (!keys.length) return null;
  for (const key of keys) validate(RESET_KEYS.includes(key), `Unknown reset option "${key}"`);
  for (const key of keys) validate(Number.isFinite(options[key]), `Reset option ${key} must be a finite number`);
  return options;
}

async function reset(msg) {
  validate(slots.length && envs, 'Send hello before reset');
  const seeds = perEnv('seeds', msg.seeds);
  const options = perEnv('options', msg.options);
  const starts = options.map(explicitStart);
  for (const seed of seeds) validate(seed === null || Number.isSafeInteger(seed), 'A seed must be an integer or null');
  const results = [];
  for (const [i, slot] of slots.entries()) {
    try {
      const env = await envs.ensure(i);
      slot.finished = false;
      if (seeds[i] !== null) slot.sampler.seed(seeds[i]);
      slot.start = starts[i] ?? slot.sampler.next();
      results.push(env.reset(slot.start, seeds[i] ?? undefined));
    } catch (error) {
      await failSlot(i, error);
    }
  }
  needsReset = false;
  return { type: 'reset', obs: results.map((r) => r.obs), info: results.map((r) => r.info) };
}

function validAction(action) {
  return Array.isArray(action) && action.length === ACTION_SIZE &&
    action.every((value, i) => Number.isFinite(value) && value >= ACTION_LOW[i] && value <= ACTION_HIGH[i]);
}

async function step(msg) {
  validate(slots.length && envs, 'Send hello before step');
  validate(!needsReset, 'Send reset before step');
  validate(Array.isArray(msg.actions) && msg.actions.length === slots.length, `Expected one action per environment (${slots.length})`);
  validate(msg.actions.every(validAction), `Each action must be ${ACTION_SIZE} finite numbers within the action bounds`);
  const rows = [];
  for (const [i, slot] of slots.entries()) {
    try {
      const env = await envs.ensure(i);
      const row = env.step(msg.actions[i]);
      if (row.terminated || row.truncated) {
        row.info.start = slot.start;
        if (config.autoReset) {
          row.info.terminalObs = row.obs;
          slot.start = slot.sampler.next();
          const next = env.reset(slot.start);
          row.obs = next.obs;
          // The label of the new episode's first state; the terminal row's own teacherAction belongs to the last state.
          if (next.info.teacherAction) row.info.nextTeacherAction = next.info.teacherAction;
        } else {
          slot.finished = true;
        }
      }
      rows.push(row);
    } catch (error) {
      await failSlot(i, error);
    }
  }
  needsReset = !config.autoReset && slots.every((slot) => slot.finished);
  return {
    type: 'step',
    obs: rows.map((r) => r.obs),
    reward: rows.map((r) => r.reward),
    terminated: rows.map((r) => r.terminated),
    truncated: rows.map((r) => r.truncated),
    info: rows.map((r) => r.info),
  };
}

async function dispatch(msg) {
  switch (msg.type) {
    case 'hello': return hello();
    case 'reset': return reset(msg);
    case 'step': return step(msg);
    case 'close': return null;
    default: throw new Error(`Unknown message type "${msg.type}"`);
  }
}

try {
  config = parseWorkerConfig(JSON.parse(process.argv[2] ?? '{}'));
} catch (error) {
  process.stdout.write(JSON.stringify({ type: 'error', message: `Invalid worker config: ${error.message}` }) + '\n');
  process.exit(1);
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  try {
    const msg = JSON.parse(line);
    const reply = await dispatch(msg);
    if (msg.type === 'close') break;
    process.stdout.write(JSON.stringify(reply) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({ type: 'error', message: error.message }) + '\n');
  }
}
dispose();
process.stdin.pause();
