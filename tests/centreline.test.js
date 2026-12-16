import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { TRACK } from '../src/config.js';
import { curvatureAt, edgeDistances, halfWidthsAt, lapLength, loadCentreline, pointAt } from '../src/track/centreline.js';
import { CENTRELINE_BUILD } from '../tools/lib/centrelineConfig.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { loadRoadGeometry } from '../tools/lib/loadRoadGeometry.js';
import { createRoadSpans } from '../tools/lib/roadSpans.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const { road, barriers } = await loadRoadGeometry(CENTRELINE_BUILD);
const spans = createRoadSpans(road, CENTRELINE_BUILD.spans, barriers);
const { samples } = loadCentreline();
const close = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} ${actual} != ${expected} ± ${tolerance}`);
const angleBetween = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('every sample of the committed centreline is on the road surface', () => {
  for (const p of samples) close(p.y, spans.heightAt(p.x, p.z) ?? NaN, 0.01, `s=${p.s}`);
});

test('the loop closes within 2 m and heading is continuous through s = 0', () => {
  const first = samples[0];
  const last = samples.at(-1);
  assert.ok(Math.hypot(first.x - last.x, first.z - last.z) <= 2.001);
  assert.ok(angleBetween(first.headingRad, last.headingRad) < 0.05);
  assert.equal(lapLength, loadCentreline().lapLength);
});

test('the lap never doubles back on itself', () => {
  const separationM = 5;
  const neighbourhoodM = 40;
  for (const a of samples) {
    for (const b of samples) {
      const along = b.s - a.s;
      if (along <= neighbourhoodM || lapLength - along <= neighbourhoodM) continue;
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > separationM, `s=${a.s} and s=${b.s}`);
    }
  }
});

test('s = 0 is abeam the spawn point', () => {
  const [x, z] = TRACK.startLine.source.map((value) => value * TRACK.metresPerSourceUnit);
  const start = pointAt(0);
  const along = (x - start.x) * Math.sin(start.headingRad) + (z - start.z) * Math.cos(start.headingRad);
  close(along, 0, 0.25);
  assert.ok(Math.hypot(x - start.x, z - start.z) < 2);
});

test('pointAt returns samples exactly, interpolates between them and wraps', () => {
  const [a, b] = samples.slice(100, 102);
  close(pointAt(a.s).x, a.x, 1e-3); // s is stored to the millimetre
  close(pointAt((a.s + b.s) / 2).x, (a.x + b.x) / 2, 1e-3);
  close(pointAt((a.s + b.s) / 2).y, (a.y + b.y) / 2, 1e-3);
  close(pointAt(a.s + lapLength).z, a.z, 1e-3);
  close(pointAt(a.s - lapLength).z, a.z, 1e-3);
  assert.deepEqual(Object.keys(pointAt(5)).sort(), ['headingRad', 'x', 'y', 'z']);
});

test('pointAt interpolates heading the short way round', () => {
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    const bend = angleBetween(a.headingRad, b.headingRad);
    const mid = pointAt(a.s + lapLength / samples.length / 2).headingRad;
    assert.ok(angleBetween(mid, a.headingRad) <= bend + 1e-6, `s=${a.s}`);
  }
});

test('curvatureAt agrees in sign and size with the change of heading', () => {
  const reach = 6;
  let checked = 0;
  for (let s = 0; s < lapLength; s += 25) {
    const turn = pointAt(s + reach).headingRad - pointAt(s - reach).headingRad;
    const measured = Math.atan2(Math.sin(turn), Math.cos(turn)) / (2 * reach);
    close(curvatureAt(s), measured, 0.01, `s=${s}`);
    checked++;
  }
  assert.ok(checked > 200);
});

test('edgeDistances is the half-widths shifted by the offset, left positive', () => {
  const { left, right } = halfWidthsAt(1500);
  assert.deepEqual(edgeDistances(1500, 0), { left, right });
  close(edgeDistances(1500, 2).left, left - 2, 1e-12);
  close(edgeDistances(1500, 2).right, right + 2, 1e-12);
});

test('edgeDistances matches the mesh at 50 random points', () => {
  let state = 20261216;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  // Between 2 m samples the half-widths are interpolated, so compare where the edges run smoothly;
  // at a junction the true edge jumps by metres inside one sample.
  const steadyM = 0.25;
  const steady = (i) => [-2, -1, 0, 1].every((k) => {
    const p = samples[(i + k + samples.length) % samples.length];
    const q = samples[(i + k + 1 + samples.length) % samples.length];
    return Math.abs(p.leftHalfWidth - q.leftHalfWidth) < steadyM
      && Math.abs(p.rightHalfWidth - q.rightHalfWidth) < steadyM
      && p.leftHalfWidth + p.rightHalfWidth < CENTRELINE_BUILD.review.wideAboveM;
  });
  let checked = 0;
  while (checked < 50) {
    const s = random() * lapLength;
    if (!steady(Math.floor((s / lapLength) * samples.length))) continue;
    const { x, z, headingRad } = pointAt(s);
    const widths = halfWidthsAt(s);
    const offset = (random() * 2 - 1) * 0.7 * Math.min(widths.left, widths.right);
    const [lx, lz] = [Math.cos(headingRad), -Math.sin(headingRad)];
    const truth = spans.spanAt(x + offset * lx, z + offset * lz, lx, lz);
    const predicted = edgeDistances(s, offset);
    close(predicted.left, truth.forward, 0.35, `left at s=${s.toFixed(1)} offset ${offset.toFixed(2)}`);
    close(predicted.right, truth.backward, 0.35, `right at s=${s.toFixed(1)} offset ${offset.toFixed(2)}`);
    checked++;
  }
});

test('no corner is tighter than 10 m', () => {
  // A guard against cusps and kinks. The car itself can turn in about 4 m.
  const minRadiusM = 10;
  for (const p of samples) assert.ok(Math.abs(p.curvature) <= 1 / minRadiusM, `radius ${(1 / Math.abs(p.curvature)).toFixed(1)} m at s=${p.s}`);
});

test('the centreline does not pass through any guardrail or wall', async (t) => {
  await R.init();
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  t.after(() => world.free());
  const spawn = addSpa(world, await loadCollisionScene());
  const isWall = (collider) => spawn.walls.has(collider.handle) && spawn.walls.get(collider.handle) !== 'lamp';
  const crossings = [];
  samples.forEach((a, i) => {
    const b = samples[(i + 1) % samples.length];
    for (const height of [0.4, 0.9]) {
      const ray = new R.Ray({ x: a.x, y: a.y + height, z: a.z }, { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z });
      const hit = world.castRay(ray, 1, true, undefined, undefined, undefined, undefined, isWall);
      if (hit) crossings.push(`s=${a.s.toFixed(0)} ${spawn.walls.get(hit.collider.handle)}`);
    }
  });
  assert.deepEqual(crossings, []);
});
