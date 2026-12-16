/**
 * Observation builder for the RL interface contract (docs/rl-contract.md).
 *
 * Pure function: no Three.js, no DOM, no physics engine. The vector is finite,
 * normalised and clipped, and contains no absolute position.
 */
import { curvatureAt, halfWidthsAt } from '../track/centreline.js';

/** Every number used by the observation builder, with units. */
export const OBSERVATION_CONFIG = Object.freeze({
  /** Forward speed scale, m/s. */
  forwardSpeedScaleMps: 80,
  /** Lateral speed scale, m/s. */
  lateralSpeedScaleMps: 20,
  /** Yaw rate scale, rad/s. */
  yawRateScaleRadps: 2,
  /** Steering angle scale, rad. */
  steeringAngleScaleRad: 0.6,
  /** Action scale (actions are already normalised to [-1, 1]). */
  actionScale: 1,
  /** Scale for dimensionless inputs that need no scaling. */
  unitScale: 1,
  /** Smallest road half-width used as a divisor, m. */
  lateralOffsetMinHalfWidthM: 1,
  /** Number of road edges averaged for the local half-width. */
  halfWidthAverageEdges: 2,
  /** Look-ahead distances for curvature, m. */
  curvatureLookaheadDistancesM: Object.freeze([10, 20, 40, 80, 160, 300]),
  /** Curvature look-ahead angle scale, rad. */
  curvatureAngleScaleRad: 3,
  /** Look-ahead distance for the two road half-widths, m. */
  halfWidthLookaheadM: 40,
  /** Road half-width scale, m. */
  halfWidthScaleM: 10,
  /** Lateral acceleration limit used for required corner speed, m/s^2. */
  maxLateralAccelMps2: 9,
  /** Maximum speed used for required corner speed, m/s. */
  requiredSpeedMaxMps: 80,
  /** Surface name that counts as on-road. */
  onRoadSurface: 'asphalt',
  /** Lower clip bound, dimensionless. */
  clipMin: -1,
  /** Upper clip bound, dimensionless. */
  clipMax: 1,
});

/** Observation element names in vector order. */
export const OBSERVATION_NAMES = Object.freeze([
  'forwardSpeed',
  'lateralSpeed',
  'yawRate',
  'steeringAngle',
  'lastSteer',
  'lastThrottleBrake',
  'lateralOffsetRatio',
  'headingErrorSin',
  'headingErrorCos',
  'curvature10',
  'curvature20',
  'curvature40',
  'curvature80',
  'curvature160',
  'curvature300',
  'halfWidthLeft40',
  'halfWidthRight40',
  'offAsphaltFraction',
  'requiredCornerSpeed',
]);

export const OBSERVATION_SIZE = OBSERVATION_NAMES.length;
export const OBSERVATION_LOW = Object.freeze(OBSERVATION_NAMES.map(() => OBSERVATION_CONFIG.clipMin));
export const OBSERVATION_HIGH = Object.freeze(OBSERVATION_NAMES.map(() => OBSERVATION_CONFIG.clipMax));

const finiteOrZero = (value) => (Number.isFinite(value) ? value : 0);
const clip = (value, min, max) => Math.min(max, Math.max(min, value));

function actionComponents(action) {
  if (Array.isArray(action)) return { steer: action[0], throttleBrake: action[1] };
  if (action && typeof action === 'object') return { steer: action.steer, throttleBrake: action.throttleBrake };
  return { steer: 0, throttleBrake: 0 };
}

function makeNormalizer(config) {
  const normalize = (raw, scale) => clip(finiteOrZero(raw) / scale, config.clipMin, config.clipMax);
  return normalize;
}

/**
 * Builds an observation function bound to a track frame.
 *
 * @param {{ curvatureAt: (s: number) => number, halfWidthsAt: (s: number) => { left: number, right: number } }} track
 * @param {typeof OBSERVATION_CONFIG} [config]
 * @returns {{ build: (state: object, progressInfo: object, lastAction?: number[]) => number[], config: object, size: number }}
 */
export function createObsBuilder(track, config = OBSERVATION_CONFIG) {
  const normalize = makeNormalizer(config);
  const distances = config.curvatureLookaheadDistancesM;

  function build(state, progressInfo, lastAction) {
    const velocity = state.localVelocity ?? {};
    const surfaces = Array.isArray(state.surfaces) ? state.surfaces : [];
    const s = finiteOrZero(progressInfo.s);
    const offset = finiteOrZero(progressInfo.lateralOffset);
    const headingError = finiteOrZero(progressInfo.headingError);
    const action = actionComponents(lastAction);

    const localWidths = track.halfWidthsAt(s);
    const meanHalfWidth = Math.max(
      config.lateralOffsetMinHalfWidthM,
      (finiteOrZero(localWidths.left) + finiteOrZero(localWidths.right)) / config.halfWidthAverageEdges,
    );

    const aheadCurvatures = distances.map((distance) => ({
      distance,
      curvature: finiteOrZero(track.curvatureAt(s + distance)),
    }));
    const maxAbsCurvature = aheadCurvatures.reduce((max, entry) => Math.max(max, Math.abs(entry.curvature)), 0);
    const requiredSpeed = maxAbsCurvature > 0
      ? Math.min(config.requiredSpeedMaxMps, Math.sqrt(config.maxLateralAccelMps2 / maxAbsCurvature))
      : config.requiredSpeedMaxMps;

    const widthAhead = track.halfWidthsAt(s + config.halfWidthLookaheadM);
    const offAsphalt = surfaces.length
      ? surfaces.filter((surface) => surface !== config.onRoadSurface).length / surfaces.length
      : 0;

    const values = [
      normalize(velocity.forward, config.forwardSpeedScaleMps),
      normalize(velocity.lateral, config.lateralSpeedScaleMps),
      normalize(state.yawRate, config.yawRateScaleRadps),
      normalize(state.steeringAngle, config.steeringAngleScaleRad),
      normalize(action.steer, config.actionScale),
      normalize(action.throttleBrake, config.actionScale),
      normalize(offset / meanHalfWidth, config.unitScale),
      normalize(Math.sin(headingError), config.unitScale),
      normalize(Math.cos(headingError), config.unitScale),
      ...aheadCurvatures.map(({ distance, curvature }) =>
        normalize(curvature * distance, config.curvatureAngleScaleRad)),
      normalize(widthAhead.left, config.halfWidthScaleM),
      normalize(widthAhead.right, config.halfWidthScaleM),
      normalize(offAsphalt, config.unitScale),
      normalize(requiredSpeed, config.requiredSpeedMaxMps),
    ];
    return values;
  }

  return Object.freeze({ build, config, size: OBSERVATION_SIZE });
}

const defaultBuilder = createObsBuilder({ curvatureAt, halfWidthsAt });

/**
 * Observation vector per docs/rl-contract.md: 19 normalised floats clipped to
 * [-1, 1], in the order of OBSERVATION_NAMES.
 */
export function build(state, progressInfo, lastAction) {
  return defaultBuilder.build(state, progressInfo, lastAction);
}
