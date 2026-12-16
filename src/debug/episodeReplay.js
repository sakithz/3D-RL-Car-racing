/**
 * Episode recording and replay format for the RL debug viewer.
 *
 * An episode JSON file stores the env start options and the [steer,
 * throttleBrake] action for every decision, so loading it and re-running the
 * headless environment reproduces the episode. Pure module: safe in Node.
 */
import { RESET_DEFAULTS } from '../rl/defaults.js';

/** Format constants for episode files. */
export const EPISODE_FORMAT = Object.freeze({
  /** Format version written to and accepted from files. */
  version: 1,
  /** Contract decision length in physics ticks (docs/rl-contract.md). */
  decisionTicks: 4,
  /** Cars an episode may be recorded with. */
  cars: Object.freeze(['porsche', 'g63']),
  /** Default car when an episode does not name one. */
  defaultCar: 'porsche',
  /** Valid action range for each action component, contract units. */
  actionMin: -1,
  actionMax: 1,
  /** Number of values in one action row. */
  actionSize: 2,
  /** Start option keys accepted in an episode file. */
  startOptionKeys: Object.freeze(['startS', 'lateralOffset', 'headingOffset', 'speed']),
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

function normaliseAction(action, { clip = false } = {}) {
  if (!Array.isArray(action) || action.length !== EPISODE_FORMAT.actionSize) {
    throw new TypeError(`An action must be an array of ${EPISODE_FORMAT.actionSize} numbers, got ${JSON.stringify(action)}`);
  }
  return action.map((component) => {
    if (!Number.isFinite(component)) throw new TypeError(`Action values must be finite, got ${component}`);
    if (!clip && (component < EPISODE_FORMAT.actionMin || component > EPISODE_FORMAT.actionMax)) {
      throw new RangeError(
        `Action value ${component} is outside [${EPISODE_FORMAT.actionMin}, ${EPISODE_FORMAT.actionMax}]`,
      );
    }
    return clip ? clamp(component, EPISODE_FORMAT.actionMin, EPISODE_FORMAT.actionMax) : component;
  });
}

function normaliseStartOptions(options = {}, { strict = false } = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('startOptions must be an object');
  }
  return Object.fromEntries(EPISODE_FORMAT.startOptionKeys.map((key) => {
    const value = options[key] ?? RESET_DEFAULTS[key];
    if (!Number.isFinite(value)) throw new TypeError(`startOptions.${key} must be a finite number, got ${value}`);
    return [key, strict ? value : finiteOr(value, RESET_DEFAULTS[key])];
  }));
}

/**
 * Small recorder for a live episode. Actions are copied in so later edits to
 * the caller's arrays cannot change the recording.
 *
 * @param {{ startOptions?: object, car?: string, decisionTicks?: number }} [options]
 */
export function createEpisodeRecorder({ startOptions = {}, car = EPISODE_FORMAT.defaultCar, decisionTicks = EPISODE_FORMAT.decisionTicks } = {}) {
  if (!EPISODE_FORMAT.cars.includes(car)) throw new RangeError(`Unknown car "${car}"`);
  if (!Number.isInteger(decisionTicks) || decisionTicks <= 0) {
    throw new RangeError(`decisionTicks must be a positive integer, got ${decisionTicks}`);
  }
  const savedStartOptions = normaliseStartOptions(startOptions);
  const actions = [];

  function record(action) {
    actions.push(normaliseAction(action, { clip: true }));
  }

  function toJSON() {
    return {
      version: EPISODE_FORMAT.version,
      car,
      decisionTicks,
      startOptions: { ...savedStartOptions },
      actions: actions.map((action) => [...action]),
    };
  }

  return Object.freeze({
    record,
    toJSON,
    toJSONString: () => JSON.stringify(toJSON()),
    get decisionCount() {
      return actions.length;
    },
    startOptions: Object.freeze({ ...savedStartOptions }),
    car,
    decisionTicks,
  });
}

/**
 * Parses and validates an episode object or JSON string.
 *
 * @param {string | object} input
 * @returns {{ version: number, car: string, decisionTicks: number, startOptions: { startS: number, lateralOffset: number, headingOffset: number, speed: number }, actions: number[][] }}
 */
export function parseEpisode(input) {
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch (error) {
      throw new SyntaxError(`Episode file is not valid JSON: ${error.message}`);
    }
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new TypeError('Episode must be a JSON object');
  }
  if (data.version !== EPISODE_FORMAT.version) {
    throw new RangeError(`Unsupported episode version ${data.version}; expected ${EPISODE_FORMAT.version}`);
  }
  const car = data.car ?? EPISODE_FORMAT.defaultCar;
  if (!EPISODE_FORMAT.cars.includes(car)) throw new RangeError(`Unknown car "${car}"`);
  const decisionTicks = data.decisionTicks ?? EPISODE_FORMAT.decisionTicks;
  if (!Number.isInteger(decisionTicks) || decisionTicks <= 0) {
    throw new RangeError(`decisionTicks must be a positive integer, got ${decisionTicks}`);
  }
  if (!Array.isArray(data.actions)) throw new TypeError('Episode actions must be an array');
  return {
    version: EPISODE_FORMAT.version,
    car,
    decisionTicks,
    startOptions: normaliseStartOptions(data.startOptions === undefined ? {} : data.startOptions),
    actions: data.actions.map((action) => normaliseAction(action)),
  };
}

/** Pretty JSON text for saving an episode. */
export function serializeEpisode(episode) {
  return JSON.stringify(parseEpisode(episode), null, 2);
}
