import { LAP_WAYPOINTS } from './lapWaypoints.js';

/** A wedge or step this close (m) to the lap path counts as on the racing line. */
export const RACING_LINE_METRES = 3;
const SAMPLE_METRES = 0.25;

/**
 * Returns a test for "within RACING_LINE_METRES of the lap path", where the lap path is the
 * closed polyline through LAP_WAYPOINTS, sampled every SAMPLE_METRES.
 * @param {number} metresPerSourceUnit scale from src/config.js
 * @returns {(x: number, z: number) => boolean} x, z in metres
 */
export function createRacingLineTest(metresPerSourceUnit) {
  const corners = LAP_WAYPOINTS.map(([x, z]) => [x * metresPerSourceUnit, z * metresPerSourceUnit]);
  const samples = [];
  corners.forEach(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % corners.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / SAMPLE_METRES));
    for (let k = 0; k < steps; k++) {
      samples.push([ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps]);
    }
  });
  return (x, z) => samples.some(([sx, sz]) => Math.hypot(sx - x, sz - z) <= RACING_LINE_METRES);
}
