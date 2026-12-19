import { longitudinal } from '../physics/telemetry.js';
import { loadCentreline } from '../track/centreline.js';
import { createLapProgress } from '../track/lapProgress.js';
import { yawOf } from './state.js';

export function progressSample(body, dt) {
  const { x, z } = body.translation();
  return { x, z, headingRad: yawOf(body.rotation()), speed: longitudinal(body).forward, dt };
}

export function createLapSource() {
  return fromLapProgress(createLapProgress(loadCentreline()));
}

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
  let info;
  return {
    get info() { return info; },
    reset(startS, sample) {
      // Project the settled pose for observation zero without crediting any distance.
      info = undefined;
      if (sample) {
        lapProgress.reset(startS);
        info = { ...lapProgress.update(sample), progressDelta: 0, sMax: 0, laps: 0 };
      }
      lapProgress.reset(startS);
    },
    getProgress(sample) {
      info = lapProgress.update(sample);
      return info.sMax;
    },
  };
}
