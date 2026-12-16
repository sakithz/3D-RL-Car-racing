/** Lamp posts that stand within the road, or within a margin of it, measured from the centreline. */

/**
 * @param {{ lapLength: number, samples: object[] }} centreline
 * @param {number[][]} lamps [x, y, z, yaw] per post, in metres
 * @param {number} marginM how far beyond the road edge still counts
 */
export function lampsNearCentreline({ lapLength, samples }, lamps, marginM) {
  const found = [];
  lamps.forEach(([x, , z], index) => {
    let best = { squared: Infinity };
    samples.forEach((a, i) => {
      const b = samples[(i + 1) % samples.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSquared = dx * dx + dz * dz;
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared));
      const ex = x - (a.x + t * dx);
      const ez = z - (a.z + t * dz);
      const squared = ex * ex + ez * ez;
      if (squared < best.squared) best = { squared, a, b, t, left: ex * dz - ez * dx > 0 };
    });
    const { a, b, t, left } = best;
    const key = left ? 'leftHalfWidth' : 'rightHalfWidth';
    const halfWidthM = a[key] + (b[key] - a[key]) * t;
    const offsetM = Math.sqrt(best.squared);
    if (offsetM > halfWidthM + marginM) return;
    const bS = b.s < a.s ? lapLength : b.s;
    found.push({
      index, x, z,
      s: a.s + (bS - a.s) * t,
      side: left ? 'left' : 'right',
      offsetM, halfWidthM,
      onAsphalt: offsetM <= halfWidthM,
    });
  });
  return found.sort((p, q) => p.s - q.s);
}
