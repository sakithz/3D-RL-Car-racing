import assert from 'node:assert/strict';
import test from 'node:test';
import { CENTRELINE_BUILD } from '../tools/lib/centrelineConfig.js';
import { LAP_WAYPOINTS, ROUTE_PLACES } from '../tools/lib/lapWaypoints.js';
import { guideWaypoints } from '../tools/lib/routeChoices.js';

const PLACES = {
  first: { from: 1, to: 3, options: { straight: [[10, 10]], chicane: [[20, 20], [21, 21]] } },
};
const WAYPOINTS = [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]];

test('the configured choices give the lap waypoints the centreline has always used', () => {
  assert.deepEqual(guideWaypoints(LAP_WAYPOINTS, ROUTE_PLACES, CENTRELINE_BUILD.routeChoices), LAP_WAYPOINTS);
});

test('a chosen option replaces the waypoints strictly between its two ends', () => {
  assert.deepEqual(guideWaypoints(WAYPOINTS, PLACES, { first: 'chicane' }), [[0, 0], [1, 1], [20, 20], [21, 21], [3, 3], [4, 4]]);
  assert.deepEqual(guideWaypoints(WAYPOINTS, PLACES, { first: 'straight' }), [[0, 0], [1, 1], [10, 10], [3, 3], [4, 4]]);
});

test('every place has one choice, and each choice names an option that exists', () => {
  assert.throws(() => guideWaypoints(WAYPOINTS, PLACES, {}), /No route choice set for "first"/);
  assert.throws(() => guideWaypoints(WAYPOINTS, PLACES, { first: 'straight', second: 'straight' }), /not a place/);
  assert.throws(() => guideWaypoints(WAYPOINTS, PLACES, { first: 'loop' }), /has no option "loop"/);
});

test('every place in ROUTE_PLACES is chosen in CENTRELINE_BUILD.routeChoices, and its ends are in order', () => {
  assert.deepEqual(Object.keys(CENTRELINE_BUILD.routeChoices).sort(), Object.keys(ROUTE_PLACES).sort());
  for (const [name, place] of Object.entries(ROUTE_PLACES)) {
    assert.ok(place.to > place.from, name);
    assert.ok(Object.keys(place.options).includes(CENTRELINE_BUILD.routeChoices[name]), name);
  }
});
