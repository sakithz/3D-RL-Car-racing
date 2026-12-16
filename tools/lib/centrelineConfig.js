/** Settings for rebuilding the lap centreline from the road mesh. Units are in the key names. */
export const CENTRELINE_BUILD = Object.freeze({
  /**
   * One entry per place in ROUTE_PLACES (tools/lib/lapWaypoints.js), naming the option to take.
   * Switching a place is one line here, then `npm run track:centreline`.
   */
  routeChoices: Object.freeze({
    busStop: 'straight',
    lesCombes: 'straight',
  }),
  sampleSpacingM: 2,
  spans: Object.freeze({
    cellSizeM: 10,
    /** Seams between collision meshes are up to 0.5 m wide (docs/collision.md) and are not road edges. */
    seamToleranceM: 0.5,
    maxReachM: 40,
  }),
  barriers: Object.freeze({
    /** Walls are sliced this far above the road next to them; a car would hit anything here. */
    sliceHeightM: 0.5,
    /** A wall further than this from any road is not a road edge. */
    roadSearchM: 3,
  }),
  route: Object.freeze({
    /** Raster cell for the first rough route. */
    cellSizeM: 0.75,
    /** How far a rough waypoint may move to reach the nearest road cell. */
    waypointSnapM: 40,
    /** Edge distance at which a route step costs its plain length; nearer the edge costs more. */
    centringReferenceM: 5,
    /** Indices into LAP_WAYPOINTS that are not used to build the route, if one snaps to a side road. */
    skipWaypoints: Object.freeze([]),
  }),
  centring: Object.freeze({
    /** Passes of "cast across the road, move to the middle". */
    passes: 6,
    /** Window over which the direction used for each cross-section is averaged. */
    tangentWindowM: 16,
    /**
     * A cross-section this much wider than the median of its window has a side road or stub
     * opening into it, so its middle is meaningless and the median correction is used instead.
     */
    medianWindowM: 30,
    sideRoadWideningM: 3,
    /** Wider than this is an open pad (La Source), where "the middle" is not defined: keep the route. */
    openPadAboveM: 30,
  }),
  bridging: Object.freeze({
    /** A run wider than this is treated as a junction... */
    junctionAboveM: 14,
    /** ...and replaced by a smooth curve between its ends, if the run is no longer than this... */
    maxRunM: 180,
    /** ...after growing it by this much at each end so the curve leaves from clean road... */
    padM: 14,
    /** ...and only if the whole curve keeps this far from the road edges. */
    minEdgeClearanceM: 1.5,
  }),
  smoothing: Object.freeze({
    windowM: 10,
    passes: 3,
    /** Smoothing may not bring a point closer than this to a road edge. */
    minEdgeClearanceM: 1,
  }),
  /** Corners tighter than minRadiusM are smoothed further, where there is asphalt to do it. */
  relaxing: Object.freeze({ minRadiusM: 13, reachM: 16, maxPasses: 400 }),
  /** A sample that lands in a seam between meshes moves to the nearest asphalt within this reach. */
  seamEscape: Object.freeze({ maxM: 0.75, stepM: 0.05, directions: 16 }),
  /** Distance either side of a sample used for heading and curvature. */
  derivativeHalfWindowM: Object.freeze({ heading: 2, curvature: 6 }),
  review: Object.freeze({ narrowBelowM: 6, wideAboveM: 16 }),
});
