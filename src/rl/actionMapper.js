/**
 * Action layer: turns a contract action [steer, throttleBrake] (docs/rl-contract.md) into the
 * physics controls { steering, throttle, brake } that the vehicle and the training environment take.
 *
 * The mapper is stateful because the steering rate limit depends on the previous steering value.
 * Call reset() at the start of every episode. The same actions from a reset mapper always give
 * the same controls.
 */

/** Every number the action layer uses, with units. */
export const ACTION_MAPPER_CONFIG = Object.freeze({
  /** Decisions per second. One decision is 4 physics ticks of 1/60 s, so 15 Hz. */
  decisionRateHz: 15,
  /** Steering command in degrees per unit of the normalised steering action (steer = 1 is 180 deg). */
  steerUnitDeg: 180,
  /** Contract steering action bounds, normalised units. */
  steerMin: -1,
  steerMax: 1,
  /** Contract throttleBrake action bounds, normalised units. */
  throttleBrakeMin: -1,
  throttleBrakeMax: 1,
  /** Steering change allowed per decision, normalised steering units. Contract key. */
  steerRateLimitPerDecision: 0.25,
  /**
   * Steering rate limit in steering degrees per second.
   * 0.25 units/decision x 15 decisions/s x 180 deg/unit = 675 deg/s.
   */
  steerRateLimitDegPerS: 675,
  /** Training speed cap, km/h. Above it forward throttle is cut to zero. */
  maxTrainingSpeedKmh: 200,
  /** Speed conversion: km/h per m/s. */
  kmhPerMps: 3.6,
  /** Physics throttle bounds. */
  throttleMin: 0,
  throttleMax: 1,
  /** Physics brake bounds. */
  brakeMin: 0,
  brakeMax: 1,
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

function actionParts(action) {
  if (Array.isArray(action)) return { steer: action[0], throttleBrake: action[1] };
  if (action && typeof action === 'object') return { steer: action.steer, throttleBrake: action.throttleBrake };
  return { steer: 0, throttleBrake: 0 };
}

/**
 * @param {typeof ACTION_MAPPER_CONFIG} [config]
 * @returns {{
 *   map: (action: number[] | { steer: number, throttleBrake: number }, context?: { forwardSpeedMps?: number }) => { steering: number, throttle: number, brake: number },
 *   reset: () => void,
 *   lastSteer: number,
 *   config: typeof ACTION_MAPPER_CONFIG,
 * }}
 */
export function createActionMapper(config = ACTION_MAPPER_CONFIG) {
  const rateLimit = config.steerRateLimitPerDecision;
  let lastSteer = 0;

  /**
   * @param {number[] | { steer: number, throttleBrake: number }} action contract action
   * @param {{ forwardSpeedMps?: number }} [context] car forward speed in m/s (positive forward)
   */
  function map(action, context = {}) {
    const parts = actionParts(action);
    const requestedSteer = clamp(finiteOr(parts.steer, 0), config.steerMin, config.steerMax);
    const requestedThrottleBrake = clamp(
      finiteOr(parts.throttleBrake, 0),
      config.throttleBrakeMin,
      config.throttleBrakeMax,
    );

    // Rate limit after clipping the requested action.
    const change = clamp(requestedSteer - lastSteer, -rateLimit, rateLimit);
    const steering = clamp(lastSteer + change, config.steerMin, config.steerMax);
    lastSteer = steering;

    const forwardSpeedMps = finiteOr(context.forwardSpeedMps, 0);
    const overSpeedCap = forwardSpeedMps * config.kmhPerMps > config.maxTrainingSpeedKmh;
    const throttle = requestedThrottleBrake > 0 && !overSpeedCap
      ? clamp(requestedThrottleBrake, config.throttleMin, config.throttleMax)
      : 0;
    const brake = requestedThrottleBrake < 0
      ? clamp(-requestedThrottleBrake, config.brakeMin, config.brakeMax)
      : 0;
    return { steering, throttle, brake };
  }

  function reset() {
    lastSteer = 0;
  }

  return Object.freeze({
    map,
    reset,
    get lastSteer() {
      return lastSteer;
    },
    config,
  });
}
