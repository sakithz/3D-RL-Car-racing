/**
 * Curvature-based speed profile for the reference driver.
 *
 * The planner turns the centreline curvature into a cornering speed limit,
 * then looks ahead over a fixed window and lowers the target speed so the car
 * can brake to every upcoming limit using the measured braking deceleration.
 * All distances are metres, speeds m/s, curvature 1/m and acceleration m/s^2.
 */

export const SPEED_PROFILE_CONFIG = Object.freeze({
  /** a_lat_max: peak lateral acceleration allowed in a corner, m/s^2. */
  aLatMaxMps2: 12.8,
  /** Straight-line braking deceleration measured on dry asphalt, m/s^2. */
  brakingDecelMps2: 12.3,
  /** Fraction of measured braking used; below 1 leaves a safety margin. */
  brakingMargin: 0.6,
  /** Hard target-speed cap, m/s. */
  topSpeedMps: 55,
  /** Look-ahead window for upcoming corner limits, m. */
  lookAheadM: 300,
  /** Spacing of the stored profile, m. */
  stepM: 1,
});

const wrapS = (s, lapLength) => ((s % lapLength) + lapLength) % lapLength;

function assertConfig(config) {
  for (const key of ['aLatMaxMps2', 'brakingDecelMps2', 'brakingMargin', 'topSpeedMps', 'lookAheadM', 'stepM']) {
    if (!Number.isFinite(config[key]) || config[key] <= 0) {
      throw new RangeError(`${key} must be a positive finite number, got ${config[key]}`);
    }
  }
}

/**
 * Maximum cornering speed for one curvature, capped by the configured top speed.
 * v_max = sqrt(a_lat_max / |curvature|), and topSpeedMps on a straight.
 */
export function curvatureSpeedLimit(curvature, config = SPEED_PROFILE_CONFIG) {
  assertConfig(config);
  const k = Number.isFinite(curvature) ? Math.abs(curvature) : 0;
  if (k === 0) return config.topSpeedMps;
  return Math.min(config.topSpeedMps, Math.sqrt(config.aLatMaxMps2 / k));
}

/**
 * Highest speed allowed now if the car must slow to `cornerSpeedMps` over `distanceM`
 * with the configured braking deceleration and safety margin.
 */
export function brakingSpeedLimit(cornerSpeedMps, distanceM, config = SPEED_PROFILE_CONFIG) {
  assertConfig(config);
  if (distanceM < 0) throw new RangeError(`distanceM must not be negative, got ${distanceM}`);
  const decel = config.brakingDecelMps2 * config.brakingMargin;
  return Math.sqrt(cornerSpeedMps * cornerSpeedMps + 2 * decel * distanceM);
}

/**
 * Precomputes the curvature limit and target speed around a closed lap.
 *
 * @param {{ lapLength: number, curvatureAt: (s: number) => number }} track
 * @param {typeof SPEED_PROFILE_CONFIG} [config]
 */
export function createSpeedProfile(track, config = SPEED_PROFILE_CONFIG) {
  assertConfig(config);
  const { lapLength } = track;
  if (!Number.isFinite(lapLength) || lapLength <= 0) {
    throw new RangeError(`track.lapLength must be positive, got ${lapLength}`);
  }
  const count = Math.ceil(lapLength / config.stepM);
  const spacingM = lapLength / count;
  const cornerSpeeds = new Float64Array(count);
  const targetSpeeds = new Float64Array(count);
  const lookAheadSteps = Math.floor(config.lookAheadM / spacingM + 1e-12);
  const decel = config.brakingDecelMps2 * config.brakingMargin;

  for (let i = 0; i < count; i += 1) {
    cornerSpeeds[i] = curvatureSpeedLimit(track.curvatureAt(i * spacingM), config);
  }
  for (let i = 0; i < count; i += 1) {
    let best = cornerSpeeds[i];
    for (let k = 1; k <= lookAheadSteps; k += 1) {
      const distanceM = k * spacingM;
      const ahead = cornerSpeeds[(i + k) % count];
      const allowedNow = Math.sqrt(ahead * ahead + 2 * decel * distanceM);
      if (allowedNow < best) best = allowedNow;
    }
    targetSpeeds[i] = Math.min(config.topSpeedMps, best);
  }

  function indexAt(s) {
    return (wrapS(s, lapLength) / lapLength) * count;
  }

  function interpolate(values, s) {
    const position = indexAt(s);
    const index = Math.floor(position) % count;
    const t = position - Math.floor(position);
    const next = (index + 1) % count;
    return values[index] + (values[next] - values[index]) * t;
  }

  return Object.freeze({
    config,
    lapLength,
    spacingM,
    count,
    /** Curvature-only corner limit at s (not reduced for braking). */
    limitSpeedAt(s) {
      return curvatureSpeedLimit(track.curvatureAt(s), config);
    },
    /** Target speed at s: minimum over the look-ahead window, capped by top speed. */
    targetSpeedAt(s) {
      return Math.min(config.topSpeedMps, interpolate(targetSpeeds, s));
    },
    /** Sampled corner limit and planned target around the whole lap, for plotting/tests. */
    sampleProfile() {
      const samples = [];
      for (let i = 0; i < count; i += 1) {
        samples.push({
          s: i * spacingM,
          cornerSpeedMps: cornerSpeeds[i],
          targetSpeedMps: targetSpeeds[i],
        });
      }
      return samples;
    },
  });
}
