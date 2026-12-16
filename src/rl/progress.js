/**
 * Progress sources for the training environment.
 *
 * A progress source is any object with the two methods below. The environment asks it how far the
 * car has got in metres, and uses that for the no-progress timeout and for the reported progressM.
 *
 *   reset(startS, start)  starts a new episode. startS is the lap distance of the start (metres);
 *                         start is { x, z } of the car's start position.
 *   getProgress(sample)   returns metres of progress since reset. sample is
 *                         { x, z, headingRad, speed, dt }: position (m), yaw (rad), forward speed (m/s)
 *                         and the physics step (s). It never decreases during an episode.
 */

/**
 * Distance travelled: the sum of the planar distance moved since reset. Used when there is no
 * track frame to measure progress against.
 */
export function createDistanceProgress() {
  let last = null;
  let travelled = 0;
  return {
    reset(_startS, start) {
      last = start ? { x: start.x, z: start.z } : null;
      travelled = 0;
    },
    getProgress({ x, z }) {
      if (last) travelled += Math.hypot(x - last.x, z - last.z);
      last = { x, z };
      return travelled;
    },
  };
}

/**
 * Adapts src/track/lapProgress.js (createLapProgress) to the progress interface. Progress is the
 * lap progress's sMax: metres of centreline gained since reset, never decreasing.
 * @param {ReturnType<typeof import('../track/lapProgress.js').createLapProgress>} lapProgress
 */
export function fromLapProgress(lapProgress) {
  return {
    reset(startS) {
      lapProgress.reset(startS);
    },
    getProgress(sample) {
      return lapProgress.update(sample).sMax;
    },
  };
}
