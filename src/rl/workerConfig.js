/**
 * Settings of the bridge worker (src/rl/worker.js). Python passes them as one JSON object in the
 * first command-line argument. Anything not listed here is rejected, so a misspelt key cannot
 * silently change an experiment.
 */
import { CONTRACT_ENV_DEFAULTS, ENV_DEFAULTS } from './defaults.js';
import { REWARD_CONFIG } from './reward.js';
import { START_MODES, START_SAMPLER_CONFIG } from './startSampler.js';
import { TRAINING_SEGMENTS } from './trainingSegment.js';

/** Worker settings and their defaults. Times are in seconds, distances in metres. */
export const WORKER_DEFAULTS = Object.freeze({
  /** Environments inside this worker. */
  nEnvs: 1,
  /** 'real' is the Rapier simulation. 'policy' is the browser demo's equivalent (src/rl/policyEnv.js). 'stub' is a toy for transport tests. */
  backend: 'real',
  /** Reset a finished environment inside the worker and report its last observation in info.terminalObs. */
  autoReset: true,
  /** Environment i uses seed + i for its start draws and sensors, until a reset message gives its own. */
  seed: 0,
  car: ENV_DEFAULTS.car,
  timeLimitS: ENV_DEFAULTS.timeLimitS,
  noProgressWindowS: ENV_DEFAULTS.noProgressWindowS,
  noProgressMetres: ENV_DEFAULTS.noProgressMetres,
  /** True (the contract): a no-progress timeout is terminated and takes the crash penalty, reason 'no-progress'. False: the old free truncation. */
  noProgressIsFailure: CONTRACT_ENV_DEFAULTS.noProgressIsFailure,
  /** True: every reply carries the speed-profile bot's action for each state in info.teacherAction (imitation learning). */
  teacher: false,
  /** Overrides of START_SAMPLER_CONFIG. */
  start: Object.freeze({}),
  /** Overrides of REWARD_CONFIG, for experiments. The contract file is not changed. */
  reward: Object.freeze({}),
});

const BACKENDS = ['real', 'policy', 'stub'];

function onlyKnownKeys(name, given, known) {
  for (const key of Object.keys(given)) {
    if (!(key in known)) throw new RangeError(`Unknown ${name} setting "${key}"`);
  }
}

function plainObject(name, value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object`);
  }
  return value;
}

/**
 * A start mixture: a list of { weight, segmentName } or { weight, fromS, toS, speedMinMps, speedMaxMps }.
 * Each entry becomes a full segment, with the named segment's values where a name is given.
 */
function resolveMixture(entries) {
  if (!Array.isArray(entries) || entries.length === 0) throw new TypeError('start.mixture must be a non-empty list');
  return entries.map((entry) => {
    const given = plainObject('A start mixture entry', entry);
    const { segmentName, ...rest } = given;
    if (segmentName !== undefined && !(segmentName in TRAINING_SEGMENTS)) {
      throw new RangeError(`A mixture segmentName must be one of ${Object.keys(TRAINING_SEGMENTS).join(', ')}, got ${segmentName}`);
    }
    const base = segmentName === undefined ? {} : TRAINING_SEGMENTS[segmentName];
    const segment = { ...START_SAMPLER_CONFIG.segment, ...base, ...rest };
    if (!Number.isFinite(segment.weight) || segment.weight <= 0) throw new RangeError(`A mixture weight must be positive, got ${segment.weight}`);
    return Object.freeze(segment);
  });
}

/** Validates the raw settings and returns them with the defaults filled in. */
export function parseWorkerConfig(raw = {}) {
  const given = plainObject('The worker config', raw);
  onlyKnownKeys('worker', given, WORKER_DEFAULTS);
  const config = { ...WORKER_DEFAULTS, ...given };
  if (!Number.isSafeInteger(config.nEnvs) || config.nEnvs < 1) throw new RangeError(`nEnvs must be a positive integer, got ${config.nEnvs}`);
  if (!BACKENDS.includes(config.backend)) throw new RangeError(`backend must be one of ${BACKENDS.join(', ')}, got ${config.backend}`);
  if (typeof config.autoReset !== 'boolean') throw new TypeError('autoReset must be true or false');
  if (typeof config.noProgressIsFailure !== 'boolean') throw new TypeError('noProgressIsFailure must be true or false');
  if (typeof config.teacher !== 'boolean') throw new TypeError('teacher must be true or false');
  for (const name of ['seed', 'timeLimitS', 'noProgressWindowS', 'noProgressMetres']) {
    if (!Number.isFinite(config[name])) throw new TypeError(`${name} must be a finite number, got ${config[name]}`);
  }
  onlyKnownKeys('start', plainObject('start', config.start), START_SAMPLER_CONFIG);
  onlyKnownKeys('reward', plainObject('reward', config.reward), REWARD_CONFIG);
  if (config.start.mode !== undefined && !START_MODES.includes(config.start.mode)) {
    throw new RangeError(`start.mode must be one of ${START_MODES.join(', ')}, got ${config.start.mode}`);
  }
  const { segmentName } = config.start;
  if (segmentName && !(segmentName in TRAINING_SEGMENTS)) {
    throw new RangeError(`start.segmentName must be one of ${Object.keys(TRAINING_SEGMENTS).join(', ')}, got ${segmentName}`);
  }
  const segment = { ...START_SAMPLER_CONFIG.segment, ...(segmentName ? TRAINING_SEGMENTS[segmentName] : {}), ...config.start.segment };
  const mixture = config.start.mixture === null || config.start.mixture === undefined
    ? null
    : resolveMixture(config.start.mixture);
  config.start = { ...START_SAMPLER_CONFIG, ...config.start, segment, mixture };
  config.reward = { ...REWARD_CONFIG, ...config.reward };
  return Object.freeze(config);
}
