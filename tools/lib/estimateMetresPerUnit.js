import { SPA_REFERENCE } from './spaReference.js';

/**
 * Metres-per-source-unit factor implied by each measurement.
 * @param {{ roadWidth: { median: number }, lapLengthChord: number }} scale
 * @param {number} heightRange road height range in source units
 */
export function estimateMetresPerUnit(scale, heightRange) {
  const { min, max } = SPA_REFERENCE.roadWidthMetres;
  return {
    fromRoadWidth: { min: min / scale.roadWidth.median, max: max / scale.roadWidth.median },
    fromLapLength: SPA_REFERENCE.lapLengthMetres / scale.lapLengthChord,
    fromHeightRange: SPA_REFERENCE.elevationRangeMetres / heightRange,
  };
}
