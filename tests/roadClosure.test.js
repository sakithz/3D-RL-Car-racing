import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { Raycaster, Vector3 } from 'three';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createRoadClosure } from '../src/track/roadClosure.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

test('both approaches to the closed La Source spur show a wall at the physical impact point', async t => {
  await R.init();
  const world = new R.World({ x: 0, y: 0, z: 0 });
  t.after(() => world.free());
  const spawn = addSpa(world, await loadCollisionScene());
  world.step();
  const closure = createRoadClosure(world, spawn.walls);
  closure.computeBoundingBox();
  assert.ok(closure.boundingBox.min.x > 655 && closure.boundingBox.max.x < 685, "only the spur entrance");
  const direction = new Vector3(0, 0, -1);
  const range = 20;
  // The G63 hits the first panel at x = 666.64 m when accelerating straight from the grid.
  for (const x of [666.64, 677]) {
    const origin = new Vector3(x, 64.2, -945);
    const hit = world.castRay(new R.Ray(origin, direction), range, true);
    assert.equal(spawn.walls.get(hit.collider.handle), 'wall');
    const [visible] = new Raycaster(origin, direction, 0, range).intersectObject(closure);
    assert.ok(visible, 'road closure should be visible from the approach');
    assert.ok(Math.abs(visible.distance - hit.timeOfImpact) < 0.001);
  }
});
