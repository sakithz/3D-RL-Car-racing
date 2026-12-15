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
   * Start line, in source-file X/Z units. UNCONFIRMED: the model has no start-line marking.
   * This is a guess beside the pit-box meshes. Owned by the checkpoints work: confirm or
   * replace it there before anything depends on it. Only the test drop point uses it now.
   */
  startLineSource: Object.freeze([3796, -4030]),
});

/** Fixed physics step. Training and the browser demo must both use it. */
export const PHYSICS = Object.freeze({
  timeStepSeconds: 1 / 60,
  /** Gravity, metres per second squared, pointing down. */
  gravity: 9.81,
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
});
