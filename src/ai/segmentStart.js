import { TRAINING_SEGMENTS } from '../rl/trainingSegment.js';
import { lapLength } from '../track/centreline.js';

/** Where AI drive's "start at segment" puts the car. */
export const SEGMENT_START_CONFIG = Object.freeze({
  /** Start speed along the track, m/s (the middle of the training range). */
  speedMps: 20,
  /** Segment used when the policy names none. */
  fallbackSegment: 'kemmel',
  /** Name of the whole lap from a standing start on the line, which has no entry in TRAINING_SEGMENTS. */
  lapName: 'lap',
  /** Start speed of the whole lap, m/s: standing. */
  lapSpeedMps: 0,
});

/**
 * The start of a named training segment: its entrance on the centre line, facing along the track.
 * @param {string | null} name a key of TRAINING_SEGMENTS; null uses the fallback
 * @returns {{ name: string, startS: number, endS: number, speedMps: number }}
 */
export function segmentStart(name, config = SEGMENT_START_CONFIG) {
  const key = name ?? config.fallbackSegment;
  if (key === config.lapName) return { name: key, startS: 0, endS: Math.round(lapLength), speedMps: config.lapSpeedMps };
  const segment = TRAINING_SEGMENTS[key];
  if (!segment) throw new RangeError(`Unknown segment "${key}"`);
  return { name: key, startS: segment.fromS, endS: segment.toS, speedMps: config.speedMps };
}

/** The HUD line for a run that started at a segment: the car's lap distance and where the segment ends. */
export function segmentHudText(currentS, { endS }) {
  return `s ${Math.round(currentS).toLocaleString('en')} m · segment ends ${endS.toLocaleString('en')} m`;
}
