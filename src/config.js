/**
 * Single source of constants shared by the browser app and the Node tools.
 * Keep this file free of DOM and Node imports so both sides can load it.
 */

/** The simulation world is measured in metres, with +Y pointing up. */
export const WORLD = Object.freeze({
  unit: 'metre',
  upAxis: 'y',
});

/** Fixed physics step. Training and the browser demo must both use it. */
export const PHYSICS = Object.freeze({
  timeStepSeconds: 1 / 60,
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
