/**
 * Real-world figures for Spa-Francorchamps, used only to judge the model's scale.
 * These are the numbers quoted in the project brief, not measurements of the file.
 */
export const SPA_REFERENCE = Object.freeze({
  lapLengthMetres: 7004,
  roadWidthMetres: Object.freeze({ min: 12, max: 14 }),
  /** Approximate height difference around the lap. */
  elevationRangeMetres: 100,
});

/** Source-file units per metre for common length units, to name the file's unit. */
export const KNOWN_UNITS = Object.freeze([
  { name: 'metre', unitsPerMetre: 1 },
  { name: 'foot', unitsPerMetre: 1 / 0.3048 },
  { name: 'centimetre', unitsPerMetre: 100 },
  { name: 'inch', unitsPerMetre: 1 / 0.0254 },
]);
