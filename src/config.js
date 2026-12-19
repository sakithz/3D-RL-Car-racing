/**
 * Single source of constants shared by the browser app and the Node tools.
 * Keep this file free of DOM and Node imports so both sides can load it.
 */

/** The simulation world is measured in metres, with +Y pointing up. */
export const WORLD = Object.freeze({
  unit: 'metre',
  upAxis: 'y',
});

/**
 * Track scale, decided from the measurements in assets/processed/track-measurements.json.
 * The lap length and the height range agree on 0.174; the road is then about 9.7 m wide.
 * This is the only place the scale lives. The processing pipeline applies it once.
 */
export const TRACK = Object.freeze({
  metresPerSourceUnit: 0.174,
  /**
   * The one start line: the car spawns here and s = 0 of the centreline is abeam this point.
   * `source` is in source-file X/Z units; `headingRad` is yaw about +Y, with 0 facing +Z.
   * The model has no start-line marking. This point is on the pit straight, 125 m before the
   * La Source braking zone (60 m before its corner entry at s 5066 m on the earlier centreline).
   * It is where the 1992 start/finish line is, to the nearest few metres of the model's layout.
   */
  startLine: Object.freeze({
    source: Object.freeze([3801.7, -4325.3]),
    headingRad: 3.06652,
  }),
});

/** Fixed physics step. Training and the browser demo must both use it. */
export const PHYSICS = Object.freeze({
  timeStepSeconds: 1 / 60,
  /** Gravity, metres per second squared, pointing down. */
  gravity: 9.81,
});

/**
 * Run profiles. A profile is a set of flags that the physics and the track build read.
 * The browser app plays with `human`, which is the game as it has always been. The headless
 * training environment (src/rl/env.js) uses `training`. Documented in docs/rl-env.md.
 *
 *  - training: the training driving rules (no automatic braking, episode ends on rollover or off-map).
 *  - assists: the live-game driving aids: automatic parking/release interlock, automatic braking on
 *    pedal release, speed-based steering limits and joystick shaping, and extra angular damping.
 *    Training turns them off; AI drive does too unless Realistic mode is on.
 *  - lamps: road lamp posts exist and can be hit and broken.
 *  - damage: impacts add to the car's damage score and damage the tyres and suspension.
 *  - tyreWear: tyres wear as they work.
 *  - fixedGrip: grip is the surface ratio times the grip scale only. Tyre temperature, wear,
 *    wetness and damage do not change it.
 *  - timeStepSeconds: the fixed physics step. Both profiles use PHYSICS.timeStepSeconds.
 */
export const PROFILES = Object.freeze({
  human: Object.freeze({
    training: false, assists: true, lamps: true, damage: true, tyreWear: true, fixedGrip: false,
    timeStepSeconds: PHYSICS.timeStepSeconds,
  }),
  training: Object.freeze({
    training: true, assists: false, lamps: false, damage: false, tyreWear: false, fixedGrip: true,
    timeStepSeconds: PHYSICS.timeStepSeconds,
  }),
});

/**
 * Values of the live-game driving assists. A profile's `assists` flag switches all of them;
 * the same numbers are used as the fixed training handling when it is off.
 */
export const DRIVING_ASSISTS = Object.freeze({
  /** Brake applied while coasting with neither pedal pressed, 0..1. */
  releaseBrake: 0.35,
  /** Speed below which a coasting car is held parked, m/s. */
  parkSpeedMs: 0.25,
  /** Extra angular damping on the chassis with assists (1/s). Training uses none. */
  angularDamping: 0.2,
  /** Steering lock used when assists are off, rad. */
  fixedMaxSteerRad: 0.54,
  /** Steering rate scale when assists are off (multiplies the tuning rate). */
  fixedSteeringRateScale: 0.85,
  /** Wheel follow rates when assists are off (1/s): turning in and returning to centre. */
  fixedSteerInRate: 6,
  fixedSteerReturnRate: 9,
  /** Joystick shaping: target = input * (base + curve * input^2). */
  steerShapingBase: 0.82,
  steerShapingCurve: 0.18,
});

/** A car is upside down (flipped) when the upright component of its body's up vector is below this. */
export const ROLLOVER = Object.freeze({
  uprightMin: 0.45,
});

/**
 * Grip of each surface, as a ratio of asphalt grip (asphalt is 1).
 * PLACEHOLDER VALUES for the car owner. The car code only reads this table. Surface names match
 * the surfaces in src/track/collisionGroups.js.
 */
export const GRIP = Object.freeze({
  asphalt: 1,
  kerb: 0.9,
  grass: 0.5,
  gravel: 0.35,
});

/**
 * Off-road safety net. The catch-all ground sits this far (metres) below the lowest terrain.
 * A car below the catch-all's top, or further than maxRoadDistanceMetres from the road,
 * is reset to the last checkpoint. maxRoadDistanceMetres must equal the offroad
 * nearRoadMetres in tools/config/collisionManifest.json (a test checks this). It is the reach of the
 * off-road ground: beyond it there is no collision, so a car would fall to the catch-all.
 */
export const SAFETY = Object.freeze({
  catchAllDepthMetres: 5,
  /** The catch-all reaches this far (metres) beyond the track's bounding box. */
  catchAllMarginMetres: 50,
  maxRoadDistanceMetres: 120,
});

/**
 * Asset paths relative to the project root.
 * The browser prefixes them with "/", Node tools resolve them from the root.
 */
export const ASSET_PATHS = Object.freeze({
  rawTrack: 'assets/raw/circuit_de_spa-francorchamps_1992_layout.glb',
  processedTrack: 'assets/processed/track.glb',
  processedCollision: 'assets/processed/track-collision.glb',
  measurements: 'assets/processed/track-measurements.json',
  centreline: 'assets/processed/centreline.json',
});
