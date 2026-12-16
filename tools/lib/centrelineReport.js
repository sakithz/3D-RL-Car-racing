/** Validation numbers for a built centreline. Pure: the caller supplies the on-asphalt test. */

function stretches(samples, matches, pickExtreme) {
  const runs = [];
  samples.forEach((sample, index) => {
    const width = sample.leftHalfWidth + sample.rightHalfWidth;
    if (!matches(width)) return;
    const last = runs.at(-1);
    if (last && last.lastIndex === index - 1) Object.assign(last, { lastIndex: index, toS: sample.s, extremeWidth: pickExtreme(last.extremeWidth, width) });
    else runs.push({ firstIndex: index, lastIndex: index, fromS: sample.s, toS: sample.s, extremeWidth: width });
  });
  const [first] = runs;
  const last = runs.at(-1);
  if (runs.length > 1 && first.firstIndex === 0 && last.lastIndex === samples.length - 1) {
    Object.assign(last, { toS: first.toS, extremeWidth: pickExtreme(last.extremeWidth, first.extremeWidth) });
    runs.shift();
  }
  return runs.map(({ fromS, toS, extremeWidth }) => ({ fromS, toS, extremeWidth }));
}

/**
 * @param {{ samples: object[] }} centreline
 * @param {(x: number, z: number) => boolean} isAsphalt
 * @param {{ narrowBelowM: number, wideAboveM: number }} review
 */
export function describeCentreline({ samples }, isAsphalt, { narrowBelowM, wideAboveM }) {
  const widths = samples.map((p) => p.leftHalfWidth + p.rightHalfWidth).sort((a, b) => a - b);
  const gaps = samples.map((p, i) => {
    const q = samples[(i + 1) % samples.length];
    return Math.hypot(q.x - p.x, q.z - p.z);
  });
  return {
    onAsphaltFraction: samples.filter((p) => isAsphalt(p.x, p.z)).length / samples.length,
    width: { min: widths[0], median: widths[Math.floor(widths.length / 2)], max: widths.at(-1) },
    narrow: stretches(samples, (width) => width < narrowBelowM, Math.min),
    wide: stretches(samples, (width) => width > wideAboveM, Math.max),
    largestJumpM: Math.max(...gaps),
    closureGapM: gaps.at(-1),
  };
}
