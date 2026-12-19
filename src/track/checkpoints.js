/**
 * Centreline, ordered checkpoints, lap counting and wrong-way detection.
 *
 * Plain JavaScript with no DOM or Three.js imports, so the browser app and
 * the Node training tools can both use it. Positions are [x, z] pairs in the
 * same units as the centreline (metres once the track scale is decided).
 */

/** Heading dot tangent below this counts as driving against the direction of travel. */
export const WRONG_WAY_DOT = 0;

/**
 * Closed polyline the car is measured against.
 * @param {number[][]} points [x, z] pairs in travel order; the last point joins back to the first
 */
export function createCentreline(points) {
  if (points.length < 3) throw new Error('A centreline needs at least 3 points');
  const segments = [];
  let length = 0;
  for (let i = 0; i < points.length; i++) {
    const [sx, sz] = points[i];
    const [ex, ez] = points[(i + 1) % points.length];
    const dx = ex - sx;
    const dz = ez - sz;
    const segmentLength = Math.hypot(dx, dz);
    if (segmentLength === 0) throw new Error(`Duplicate centreline point at index ${i}`);
    segments.push({
      start: [sx, sz],
      dx,
      dz,
      length: segmentLength,
      tangent: [dx / segmentLength, dz / segmentLength],
      distance: length,
    });
    length += segmentLength;
  }
  return { segments, length };
}

/**
 * Position and travel direction at a distance along the centreline.
 * Distances wrap, so any number maps onto one lap.
 */
export function poseAt(centreline, distance) {
  const { segments, length } = centreline;
  const d = ((distance % length) + length) % length;
  let segment = segments[segments.length - 1];
  for (const candidate of segments) {
    if (d < candidate.distance + candidate.length) {
      segment = candidate;
      break;
    }
  }
  const t = (d - segment.distance) / segment.length;
  return {
    position: [segment.start[0] + t * segment.dx, segment.start[1] + t * segment.dz],
    tangent: segment.tangent,
  };
}

/**
 * Distance along the centreline of the point nearest to `position`.
 * Also returns how far off the line the car is and the local travel direction.
 */
export function projectOntoCentreline(centreline, [x, z]) {
  let best = { distance: 0, offset: Infinity, tangent: [1, 0] };
  let bestSquared = Infinity;
  for (const segment of centreline.segments) {
    const { start, dx, dz, length } = segment;
    const t = Math.min(1, Math.max(0, ((x - start[0]) * dx + (z - start[1]) * dz) / (length * length)));
    const px = start[0] + t * dx - x;
    const pz = start[1] + t * dz - z;
    const squared = px * px + pz * pz;
    if (squared < bestSquared) {
      bestSquared = squared;
      best = { distance: segment.distance + t * length, offset: Math.sqrt(squared), tangent: segment.tangent };
    }
  }
  return best;
}

/**
 * Evenly spaced gates along the centreline. Checkpoint 0 sits on the start/finish line.
 * @returns {{ index: number, distance: number, position: number[], heading: number[] }[]}
 */
export function createCheckpoints(centreline, count, pose = poseAt) {
  if (count < 2) throw new Error('A lap needs at least 2 checkpoints');
  const spacing = centreline.length / count;
  return Array.from({ length: count }, (_, index) => {
    const distance = index * spacing;
    const { position, tangent } = pose(centreline, distance);
    return { index, distance, position, heading: tangent };
  });
}

/**
 * Tracks one car's progress through the checkpoints, in order.
 *
 * The car is assumed to start on the start/finish line (checkpoint 0). Gates
 * only count when the car moves forward through the next one in sequence, so
 * driving backwards, in circles, or skipping ahead without crossing a gate
 * earns nothing. Feed it one sample per physics step.
 *
 * @param {object} centreline from createCentreline
 * @param {object[]} checkpoints from createCheckpoints
 * @param {{ startTime?: number }} [options] simulation time (seconds) at the start line
 */
export function createLapTracker(centreline, checkpoints, { startTime = 0 } = {}) {
  const { length } = centreline;
  const gateCount = checkpoints.length;

  // Progress is unwrapped: it keeps counting up across laps, so gate targets are simple numbers.
  let progress = 0;
  let lastDistance = 0;
  // Gate g in the expanded sequence is checkpoint g % gateCount on lap floor(g / gateCount).
  let nextGate = 1;
  let lapStartTime = startTime;
  let lapTimes = [];
  let events = [];
  let wrongWay = false;

  function gateTarget(gate) {
    const lap = Math.floor(gate / gateCount);
    return lap * length + checkpoints[gate % gateCount].distance;
  }

  return {
    /**
     * Advance by one simulation sample.
     * Use an existing lap projection when the simulation already computes one.
     * @param {{ position?: number[], heading?: number[], time: number, progressInfo?: {s: number, wrongWay: boolean} }} sample
     *   heading is the car's forward direction as an [x, z] unit vector
     * @returns {{ progress: number, wrongWay: boolean, passed: object[] }}
     */
    update({ position, heading, time, progressInfo }) {
      const hit = progressInfo ? null : projectOntoCentreline(centreline, position);
      const distance = progressInfo ? progressInfo.s : hit.distance;
      let delta = distance - lastDistance;
      if (delta > length / 2) delta -= length;
      else if (delta < -length / 2) delta += length;
      lastDistance = distance;
      progress += delta;

      wrongWay = progressInfo ? progressInfo.wrongWay : heading[0] * hit.tangent[0] + heading[1] * hit.tangent[1] < WRONG_WAY_DOT;

      const passed = [];
      while (progress >= gateTarget(nextGate)) {
        const gate = nextGate % gateCount;
        const event = { type: 'checkpoint', gate, lap: Math.floor(nextGate / gateCount), time };
        passed.push(event);
        events.push(event);
        if (gate === 0) {
          const lap = { lap: lapTimes.length + 1, time: time - lapStartTime };
          lapTimes.push(lap);
          lapStartTime = time;
          const finish = { type: 'lap', lap: lap.lap, lapTime: lap.time, time };
          passed.push(finish);
          events.push(finish);
        }
        nextGate++;
      }

      return { progress, wrongWay, passed };
    },

    /**
     * Where to put the car after a reset: the last checkpoint it passed.
     * Also re-syncs the tracker so the teleport is not read as movement.
     * @returns {{ position: number[], heading: number[] }}
     */
    resetToLastCheckpoint() {
      const last = nextGate - 1;
      const checkpoint = checkpoints[last % gateCount];
      progress = Math.floor(last / gateCount) * length + checkpoint.distance;
      lastDistance = checkpoint.distance;
      wrongWay = false;
      return { position: [...checkpoint.position], heading: [...checkpoint.heading] };
    },

    get progress() {
      return progress;
    },

    get wrongWay() {
      return wrongWay;
    },

    /** Completed laps, each with its time in seconds. */
    get laps() {
      return lapTimes.map((lap) => ({ ...lap }));
    },

    /** Every checkpoint and lap event, in the order it happened. */
    get log() {
      return events.map((event) => ({ ...event }));
    },
  };
}
