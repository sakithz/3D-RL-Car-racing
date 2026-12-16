import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEBUG_OVERLAY_CONFIG,
  buildCarOverlay,
  buildOverlayGeometry,
  buildTrackPolylines,
  isOnAsphalt,
  leftNormal,
  overlayColourHex,
} from '../src/debug/overlayGeometry.js';

const config = { ...DEBUG_OVERLAY_CONFIG, sampleStride: 1 };
const track = {
  centreline: { samples: [{ s: 0 }, { s: 10 }, { s: 20 }, { s: 30 }] },
  pointAt: (s) => ({ x: s, y: 1, z: 0, headingRad: 0 }),
  halfWidthsAt: () => ({ left: 5, right: 3 }),
};
const onAsphalt = { position: { x: 10, y: 2, z: 4 }, surfaces: ['asphalt', 'asphalt', 'asphalt', 'asphalt'] };
const offAsphalt = { position: { x: 10, y: 2, z: 4 }, surfaces: ['asphalt', 'grass', 'asphalt', 'asphalt'] };

test('left normal points left of a heading in the x/z plane', () => {
  assert.deepEqual(leftNormal(0), { x: 1, z: 0 });
  const left = leftNormal(Math.PI / 2);
  assert.ok(Math.abs(left.x) < 1e-12);
  assert.ok(Math.abs(left.z + 1) < 1e-12);
});

test('centreline and both road edges are built from half-widths', () => {
  const lines = buildTrackPolylines(track, config);
  assert.equal(lines.centreline.length, 4);
  assert.equal(lines.leftEdge.length, 4);
  assert.equal(lines.rightEdge.length, 4);
  assert.deepEqual(lines.centreline[1], { x: 10, y: 1 + config.heightOffsetM, z: 0 });
  assert.equal(lines.leftEdge[1].x, 10 + 5);
  assert.equal(lines.rightEdge[1].x, 10 - 3);
  assert.equal(lines.centreline[0].y, 1 + config.heightOffsetM);
});

test('overlay colour is green on asphalt and red when any wheel is off it', () => {
  assert.equal(isOnAsphalt(onAsphalt, config), true);
  assert.equal(isOnAsphalt(offAsphalt, config), false);
  assert.equal(isOnAsphalt({ surfaces: [] }, config), false);
  assert.equal(isOnAsphalt({}, config), false);
  assert.equal(overlayColourHex(onAsphalt, config), config.onAsphaltColour);
  assert.equal(overlayColourHex(offAsphalt, config), config.offAsphaltColour);
  assert.notEqual(config.onAsphaltColour, config.offAsphaltColour);
});

test('projected point, car connector and look-ahead markers follow the centreline', () => {
  const overlay = buildOverlayGeometry({
    ...track,
    state: onAsphalt,
    progressInfo: { s: 5 },
  }, config);
  assert.equal(overlay.onAsphalt, true);
  assert.equal(overlay.colourHex, config.onAsphaltColour);
  assert.deepEqual(overlay.projectedPoint, { x: 5, y: 1 + config.heightOffsetM, z: 0 });
  assert.deepEqual(overlay.carToProjected[0], { x: 10, y: 2, z: 4 });
  assert.deepEqual(overlay.carToProjected[1], overlay.projectedPoint);
  assert.deepEqual(overlay.lookAheadMarkers.map((marker) => marker.distanceM), [10, 20, 40, 80, 160, 300]);
  assert.deepEqual(overlay.lookAheadMarkers.map((marker) => marker.s), [15, 25, 45, 85, 165, 305]);
  assert.deepEqual(overlay.lookAheadMarkers.map((marker) => marker.position.x), [15, 25, 45, 85, 165, 305]);
});

test('overlay geometry turns red when the car leaves the asphalt', () => {
  const overlay = buildOverlayGeometry({
    ...track,
    state: offAsphalt,
    progressInfo: { s: 5 },
  }, config);
  assert.equal(overlay.onAsphalt, false);
  assert.equal(overlay.colourHex, config.offAsphaltColour);
  const live = buildCarOverlay({ pointAt: track.pointAt, state: offAsphalt, progressInfo: { s: 0 } }, config);
  assert.equal(live.colourHex, config.offAsphaltColour);
});
