import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { createWorldOwner } from '../src/physics/worldOwner.js';

await R.init();

test('the owner frees once and refuses every use after disposal', () => {
  const owner = createWorldOwner(R, { x: 0, y: -9.81, z: 0 }, { timeStepSeconds: 1 / 60 });
  const { world } = owner;
  assert.ok(Math.abs(world.timestep - 1 / 60) < 1e-6);
  world.createCollider(R.ColliderDesc.cuboid(1, 1, 1));
  world.step();
  assert.equal(owner.dispose(), true);
  assert.equal(owner.disposed, true);
  assert.equal(owner.dispose(), false);
  assert.equal(world.free(), false, 'the Rapier free name is the owner dispose and is idempotent');
  assert.throws(() => world.step(), /disposed/);
  assert.throws(() => world.createCollider(R.ColliderDesc.cuboid(1, 1, 1)), /disposed/);
  assert.throws(() => { world.timestep = 1 / 30; }, /disposed/);
});

test('the owner refuses to free during a step or query and remains usable afterwards', () => {
  const owner = createWorldOwner(R, { x: 0, y: -9.81, z: 0 });
  const { world } = owner;
  world.createCollider(R.ColliderDesc.cuboid(1, 1, 1));
  let visited = 0;
  world.forEachCollider(() => {
    visited += 1;
    assert.equal(owner.busy, true);
    assert.throws(() => owner.dispose(), /during a step or query/);
    assert.equal(owner.disposed, false);
  });
  assert.equal(visited, 1);
  assert.equal(owner.busy, false);
  world.step();
  const ray = new R.Ray({ x: 0, y: 3, z: 0 }, { x: 0, y: -1, z: 0 });
  let filtered = 0;
  const hit = world.castRay(ray, 10, true, undefined, undefined, undefined, undefined, () => {
    filtered += 1;
    assert.throws(() => owner.dispose(), /during a step or query/);
    return true;
  });
  assert.ok(hit);
  assert.equal(filtered, 1);
  assert.equal(owner.busy, false);
  assert.doesNotThrow(() => world.step());
  assert.equal(owner.dispose(), true);
});
