/**
 * The lap's track frame: a closed centreline sampled about every 2 m, built from the road mesh by
 * `npm run track:centreline`. Safe in Node, the browser and a web worker.
 *
 * Conventions: metres, +Y up. s is arc length from the start line and wraps at lapLength.
 * headingRad is yaw about +Y with 0 facing +Z. Left is positive, for offsets and for curvature.
 */
import data from '../../assets/processed/centreline.json' with { type: 'json' };

const { samples } = data;

/** Length of one lap along the centreline, in metres. */
export const lapLength = data.lapLength;

const spacing = lapLength / samples.length;
const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** The two samples either side of `s`, and how far `s` is from the first to the second (0 to 1). */
function bracket(s) {
  const position = (((s % lapLength) + lapLength) % lapLength) / spacing;
  const index = Math.floor(position) % samples.length;
  return [samples[index], samples[(index + 1) % samples.length], position - Math.floor(position)];
}

const mix = (a, b, t) => a + (b - a) * t;

/**
 * @returns {{ lapLength: number, samples: { s: number, x: number, y: number, z: number,
 *   headingRad: number, leftHalfWidth: number, rightHalfWidth: number, curvature: number }[] }}
 */
export function loadCentreline() {
  return data;
}

/** Position and track heading at arc length `s` (any number; it wraps). */
export function pointAt(s) {
  const [a, b, t] = bracket(s);
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    z: mix(a.z, b.z, t),
    headingRad: wrapAngle(a.headingRad + wrapAngle(b.headingRad - a.headingRad) * t),
  };
}

/** Signed curvature at `s`, in 1/m. Positive for a left turn. */
export function curvatureAt(s) {
  const [a, b, t] = bracket(s);
  return mix(a.curvature, b.curvature, t);
}

/** Distance from the centreline to each road edge at `s`, in metres. */
export function halfWidthsAt(s) {
  const [a, b, t] = bracket(s);
  return { left: mix(a.leftHalfWidth, b.leftHalfWidth, t), right: mix(a.rightHalfWidth, b.rightHalfWidth, t) };
}

/**
 * Distance to each road edge for a point `lateralOffset` metres left of the centreline at `s`.
 * From the stored half-widths; no raycast. A negative value means the point is past that edge.
 */
export function edgeDistances(s, lateralOffset) {
  const { left, right } = halfWidthsAt(s);
  return { left: left - lateralOffset, right: right + lateralOffset };
}
