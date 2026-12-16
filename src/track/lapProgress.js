/**
 * Tracks one car's progress round a closed centreline. No DOM, no rendering, no physics engine.
 *
 * The car is projected only onto the stretch of centreline near where it was last step, so a
 * part of the lap that happens to pass close by can never capture it.
 */
export const LAP_PROGRESS = Object.freeze({
  /** The search reaches at least this far (m) either side of the previous s. */
  minWindowM: 30,
  /** ...or this many times the distance the car can cover in one step, if that is more. */
  windowSpeedFactor: 3,
  /** s moves at most this far (m) in one update, whatever the projection says. */
  maxStepM: 5,
  /** A heading error beyond this (rad) is driving the wrong way. */
  wrongWayAboveRad: Math.PI / 2,
});

const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (value, limit) => Math.min(limit, Math.max(-limit, value));

/** Nearest point to (x, z) on the part of the closed polyline within `windowM` of `centreS`. */
function projectNear({ samples, lapLength }, x, z, centreS, windowM) {
  const count = samples.length;
  const spacing = lapLength / count;
  const reach = Math.min(Math.ceil(windowM / spacing), Math.floor(count / 2));
  const middle = Math.floor(centreS / spacing);
  let best = { squared: Infinity };
  for (let k = -reach; k <= reach; k++) {
    const index = (((middle + k) % count) + count) % count;
    const a = samples[index];
    const b = samples[(index + 1) % count];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSquared = dx * dx + dz * dz;
    const t = lengthSquared ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared)) : 0;
    const ex = x - (a.x + t * dx);
    const ez = z - (a.z + t * dz);
    const squared = ex * ex + ez * ez;
    if (squared < best.squared) best = { squared, s: (index + t) * spacing, index, t };
  }
  return best;
}

function frameAt({ samples, lapLength }, s) {
  const count = samples.length;
  const position = (s / lapLength) * count;
  const index = Math.floor(position) % count;
  const t = position - Math.floor(position);
  const a = samples[index];
  const b = samples[(index + 1) % count];
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    headingRad: a.headingRad + wrapAngle(b.headingRad - a.headingRad) * t,
  };
}

/**
 * @param {{ lapLength: number, samples: { x: number, z: number, headingRad: number }[] }} centreline
 *   from loadCentreline()
 * @param {typeof LAP_PROGRESS} [config]
 */
export function createLapProgress(centreline, config = LAP_PROGRESS) {
  const { lapLength } = centreline;
  const wrapS = (value) => ((value % lapLength) + lapLength) % lapLength;
  let s = 0;
  // Unwrapped arc length travelled since reset. sMax is its high-water mark.
  let travelled = 0;
  let sMax = 0;

  return {
    /**
     * @param {{ x: number, z: number, headingRad: number, speed: number, dt: number }} car
     *   position in metres, yaw about +Y in radians, speed in m/s, dt in seconds
     * @returns {{ s: number, sMax: number, progressDelta: number, laps: number,
     *   wrongWay: boolean, lateralOffset: number, headingError: number }}
     *   s is in [0, lapLength). sMax is metres gained since reset, unwrapped, and never decreases.
     */
    update({ x, z, headingRad, speed, dt }) {
      const windowM = Math.max(config.minWindowM, config.windowSpeedFactor * Math.abs(speed) * dt);
      const found = projectNear(centreline, x, z, s, windowM);
      let delta = found.s - s;
      if (delta > lapLength / 2) delta -= lapLength;
      else if (delta < -lapLength / 2) delta += lapLength;
      delta = clamp(delta, config.maxStepM);
      s = wrapS(s + delta);
      travelled += delta;
      const progressDelta = Math.max(0, travelled - sMax);
      sMax += progressDelta;

      const frame = frameAt(centreline, s);
      const headingError = wrapAngle(headingRad - frame.headingRad);
      return {
        s,
        sMax,
        progressDelta,
        laps: Math.floor(sMax / lapLength),
        wrongWay: Math.abs(headingError) > config.wrongWayAboveRad,
        lateralOffset: (x - frame.x) * Math.cos(frame.headingRad) - (z - frame.z) * Math.sin(frame.headingRad),
        headingError,
      };
    },

    /** Starts a new episode with the car at `startS`. Progress and laps count from there. */
    reset(startS = 0) {
      s = wrapS(startS);
      travelled = 0;
      sMax = 0;
    },
  };
}
