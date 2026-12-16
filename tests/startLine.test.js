import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { TRACK } from '../src/config.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

test('the car spawns on TRACK.startLine, the only start-line constant', async (t) => {
  assert.equal('startLineSource' in TRACK, false);
  await R.init();
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  t.after(() => world.free());
  const spawn = addSpa(world, await loadCollisionScene());
  assert.equal(spawn.x, TRACK.startLine.source[0] * TRACK.metresPerSourceUnit);
  assert.equal(spawn.z, TRACK.startLine.source[1] * TRACK.metresPerSourceUnit);
  assert.equal(spawn.yaw, TRACK.startLine.headingRad);
});
