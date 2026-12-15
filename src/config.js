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
 * Asset paths relative to the project root.
 * The browser prefixes them with "/", Node tools resolve them from the root.
 */
export const ASSET_PATHS = Object.freeze({
  rawTrack: 'assets/raw/circuit_de_spa-francorchamps_1992_layout.glb',
  processedTrack: 'assets/processed/track.glb',
  processedCollision: 'assets/processed/track-collision.glb',
  measurements: 'assets/processed/track-measurements.json',
});
