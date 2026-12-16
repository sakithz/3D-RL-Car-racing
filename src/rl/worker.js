import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { ASSET_PATHS } from '../config.js';
import { loadCentreline } from '../track/centreline.js';
import { CONTROL_LIMITS } from './defaults.js';

console.log = console.info = console.debug = console.error;
const version = 1;
const fields = ['x', 'z', 'sinYaw', 'cosYaw', 'forward', 'lateral', 'yawRate', 'steeringAngle'];
const controls = Object.keys(CONTROL_LIMITS);
const bounds = Object.values(CONTROL_LIMITS);
const { lapLength } = loadCentreline();
const slots = [];
let autoReset, ready = false;

async function loadScene() {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const bytes = await readFile(ASSET_PATHS.processedCollision);
  return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')).scene;
}

function validate(condition, message) {
  if (!condition) throw new Error(message);
}

function dispose() {
  for (const { env } of slots.splice(0)) env.dispose();
  ready = false;
}

async function init({ count, backend = 'real', config = {}, auto = false }) {
  validate(!slots.length && Number.isSafeInteger(count) && count > 0, 'Expected initial positive count');
  validate(['stub', 'real'].includes(backend) && typeof auto === 'boolean', 'Invalid backend or auto');
  validate(config && typeof config === 'object' && !Array.isArray(config), 'Invalid config');
  const { createEnv } = backend === 'stub' ? await import('./stub.js') : await import('./env.js');
  const scene = backend === 'real' ? await loadScene() : undefined;
  try {
    for (let i = 0; i < count; i++) {
      const env = await createEnv({ ...config, profile: 'training', progress: 'lap', scene });
      slots.push({ env });
    }
  } catch (error) {
    dispose();
    throw error;
  }
  autoReset = auto;
  return { version, count, fields, controls, low: bounds.map(b => b[0]), high: bounds.map(b => b[1]), lapLength };
}

function observe({ position, yaw, localVelocity, yawRate, steeringAngle }) {
  const obs = [position.x, position.z, Math.sin(yaw), Math.cos(yaw),
    localVelocity.forward, localVelocity.lateral, yawRate, steeringAngle];
  validate(obs.every(Number.isFinite), 'Non-finite observation');
  return obs;
}

function reset(slot, options) {
  const state = slot.env.reset(options);
  slot.progress = state.progressM;
  return observe(state);
}

function advance(slot, action) {
  const state = slot.env.step(Object.fromEntries(controls.map((name, i) => [name, action[i]])));
  const { progressM, simTime } = state;
  const reward = progressM - slot.progress;
  slot.progress = progressM;
  const lap = progressM >= lapLength && !state.terminated;
  const terminated = state.terminated || lap;
  const truncated = state.truncated && !terminated;
  const info = { progressM, simTime, lap, reason: lap ? 'lap' : state.reason };
  let obs = observe(state);
  if (terminated || truncated) {
    if (autoReset) {
      info.terminal_observation = obs;
      obs = reset(slot, {});
    } else ready = false;
  }
  return { obs, reward, terminated, truncated, info };
}

function validAction(row) {
  return Array.isArray(row) && row.length === controls.length &&
    row.every((x, i) => Number.isFinite(x) && x >= bounds[i][0] && x <= bounds[i][1]);
}

async function dispatch(msg) {
  if (msg.op === 'init') return init(msg);
  if (msg.op === 'close') return null;
  validate(slots.length && Array.isArray(msg.rows) && msg.rows.length === slots.length, 'Expected one row per environment');
  if (msg.op === 'reset') {
    ready = false;
    const rows = slots.map((slot, i) => reset(slot, msg.rows[i]));
    ready = true;
    return rows;
  }
  validate(msg.op === 'step' && ready, 'Expected reset before step or unknown operation');
  validate(msg.rows.every(validAction), 'Invalid action batch');
  try {
    return slots.map((slot, i) => advance(slot, msg.rows[i]));
  } catch (error) {
    ready = false;
    throw error;
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  try {
    const msg = JSON.parse(line);
    const data = await dispatch(msg);
    process.stdout.write(JSON.stringify({ data }) + '\n');
    if (msg.op === 'close') break;
  } catch (error) {
    process.stdout.write(JSON.stringify({ error: error.message }) + '\n');
  }
}
dispose();
process.stdin.pause();
