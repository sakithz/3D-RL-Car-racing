/**
 * Pure geometry for the RL debug overlay. No Three.js, no DOM: the viewer turns
 * these points into lines and markers, and Node tests check the numbers.
 *
 * Track lines are the centreline and both road edges, the edges derived from
 * halfWidthsAt(). Their colour is green while the car is on asphalt and red
 * when any wheel is not on asphalt. Markers show the car's projected point s,
 * a line from the car to that point, and the look-ahead distances used by the
 * observation.
 */

/** Every number and colour the overlay uses. */
export const DEBUG_OVERLAY_CONFIG = Object.freeze({
  /** Number of centreline inputs to skip between drawn points. */
  sampleStride: 4,
  /** Lift above the stored centreline height so the lines sit on the road, m. */
  heightOffsetM: 0.35,
  /** Look-ahead marker distances along the centreline, m. */
  lookAheadDistancesM: Object.freeze([10, 20, 40, 80, 160, 300]),
  /** Colour of the lines while all wheels are on asphalt, hex RGB. */
  onAsphaltColour: 0x2ecc71,
  /** Colour of the lines when any wheel is off asphalt, hex RGB. */
  offAsphaltColour: 0xe74c3c,
  /** Colour of the projected-point marker, hex RGB. */
  projectedMarkerColour: 0x4cc9f0,
  /** Colour of the car-to-projection line, hex RGB. */
  carConnectorColour: 0xffffff,
  /** Colour of the look-ahead markers, hex RGB. */
  lookAheadMarkerColour: 0xffd166,
  /** Radius of the projected-point marker, m. */
  projectedMarkerRadiusM: 0.9,
  /** Radius of each look-ahead marker, m. */
  lookAheadMarkerRadiusM: 0.7,
  /** Surface name that counts as on asphalt. */
  onRoadSurface: 'asphalt',
  /** Line width for browsers that support it, px. */
  lineWidthPx: 2,
});

const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/** Unit normal pointing to the left of a track heading in the x/z plane. */
export function leftNormal(headingRad) {
  const heading = finiteOr(headingRad, 0);
  const z = -Math.sin(heading);
  return { x: Math.cos(heading), z: z === 0 ? 0 : z };
}

/** True while the car has surfaces and every wheel is on asphalt. */
export function isOnAsphalt(state, config = DEBUG_OVERLAY_CONFIG) {
  const surfaces = state?.surfaces;
  return Array.isArray(surfaces)
    && surfaces.length > 0
    && surfaces.every((surface) => surface === config.onRoadSurface);
}

/** Overlay line colour for the car's current surface. */
export function overlayColourHex(state, config = DEBUG_OVERLAY_CONFIG) {
  return isOnAsphalt(state, config) ? config.onAsphaltColour : config.offAsphaltColour;
}

function pointWithOffset(point, config) {
  return {
    x: finiteOr(point?.x, 0),
    y: finiteOr(point?.y, 0) + config.heightOffsetM,
    z: finiteOr(point?.z, 0),
  };
}

/**
 * Builds the three track polylines once. Each point is { x, y, z } in metres.
 *
 * @param {{ centreline: { samples: { s: number }[] }, pointAt: Function, halfWidthsAt: Function }} deps
 * @param {typeof DEBUG_OVERLAY_CONFIG} [config]
 * @returns {{ centreline: object[], leftEdge: object[], rightEdge: object[] }}
 */
export function buildTrackPolylines({ centreline, pointAt, halfWidthsAt }, config = DEBUG_OVERLAY_CONFIG) {
  const samples = centreline?.samples ?? [];
  const stride = Math.max(1, Math.floor(config.sampleStride));
  const centrelinePoints = [];
  const leftEdge = [];
  const rightEdge = [];
  for (let index = 0; index < samples.length; index += stride) {
    const s = finiteOr(samples[index].s, 0);
    const centre = pointAt(s);
    const a = pointWithOffset(centre, config);
    const widths = halfWidthsAt(s);
    const left = finiteOr(widths?.left, 0);
    const right = finiteOr(widths?.right, 0);
    const normal = leftNormal(centre?.headingRad);
    centrelinePoints.push(a);
    leftEdge.push({ x: a.x + normal.x * left, y: a.y, z: a.z + normal.z * left });
    rightEdge.push({ x: a.x - normal.x * right, y: a.y, z: a.z - normal.z * right });
  }
  return { centreline: centrelinePoints, leftEdge, rightEdge };
}

/**
 * Geometry that depends on the live car state and progress: line colour,
 * projected point marker, car-to-projection line and look-ahead markers.
 *
 * @param {{ pointAt: Function, state: object, progressInfo: object }} args
 * @param {typeof DEBUG_OVERLAY_CONFIG} [config]
 */
export function buildCarOverlay({ pointAt, state, progressInfo }, config = DEBUG_OVERLAY_CONFIG) {
  const s = finiteOr(progressInfo?.s, 0);
  const projectedPoint = pointWithOffset(pointAt(s), config);
  const position = state?.position ?? {};
  const carPoint = {
    x: finiteOr(position.x, projectedPoint.x),
    y: finiteOr(position.y, projectedPoint.y),
    z: finiteOr(position.z, projectedPoint.z),
  };
  const lookAheadMarkers = config.lookAheadDistancesM.map((distanceM) => {
    const aheadS = s + distanceM;
    return {
      distanceM,
      s: aheadS,
      position: pointWithOffset(pointAt(aheadS), config),
    };
  });
  return {
    colourHex: overlayColourHex(state, config),
    onAsphalt: isOnAsphalt(state, config),
    projectedS: s,
    projectedPoint,
    carPoint,
    carToProjected: [carPoint, projectedPoint],
    lookAheadMarkers,
  };
}

/**
 * Full overlay snapshot: static track lines plus live car geometry.
 *
 * @param {{ centreline: object, pointAt: Function, halfWidthsAt: Function, state: object, progressInfo: object }} args
 * @param {typeof DEBUG_OVERLAY_CONFIG} [config]
 */
export function buildOverlayGeometry({ centreline, pointAt, halfWidthsAt, state, progressInfo }, config = DEBUG_OVERLAY_CONFIG) {
  const lines = buildTrackPolylines({ centreline, pointAt, halfWidthsAt }, config);
  const live = buildCarOverlay({ pointAt, state, progressInfo }, config);
  return { ...live, lines };
}
