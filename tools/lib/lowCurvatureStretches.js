/** Finds the stretches of the lap where the road is close to straight. */

/** Settings for the search. Distances in metres, curvature in 1/m. */
export const STRETCH_SEARCH = Object.freeze({
  /** |curvature| is averaged over this much road, centred on each point, m. */
  smoothingM: 40,
  /** A stretch is straight while the smoothed |curvature| stays below this, 1/m (radius above 250 m). */
  maxCurvaturePerM: 0.004,
  /** Shorter stretches are ignored, m. */
  minLengthM: 300,
});

/**
 * @param {{ samples: { curvature: number }[], lapLength: number }} centreline evenly spaced samples
 * @param {typeof STRETCH_SEARCH} [config]
 * @returns {{ fromS: number, toS: number, lengthM: number }[]} the stretches, longest first
 */
export function lowCurvatureStretches({ samples, lapLength }, config = STRETCH_SEARCH) {
  const count = samples.length;
  const spacing = lapLength / count;
  const half = Math.round(config.smoothingM / spacing / 2);
  const smooth = samples.map((_, i) => {
    let sum = 0;
    for (let j = -half; j <= half; j++) sum += Math.abs(samples[(i + j + count) % count].curvature);
    return sum / (2 * half + 1);
  });
  const stretches = [];
  let first = null;
  const close = (last) => {
    const lengthM = (last - first) * spacing;
    if (lengthM >= config.minLengthM) stretches.push({ fromS: first * spacing, toS: last * spacing, lengthM });
    first = null;
  };
  for (let i = 0; i < count; i++) {
    if (smooth[i] < config.maxCurvaturePerM) first ??= i;
    else if (first !== null) close(i - 1);
  }
  if (first !== null) close(count - 1);
  return stretches.sort((a, b) => b.lengthM - a.lengthM);
}
