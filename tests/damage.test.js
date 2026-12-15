import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { impactDamage } from '../src/physics/damage.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { addPlane } from '../src/physics/carSurfaces.js';

await R.init();

test('impact damage scales with closing speed and obstacle type', () => {
  assert.equal(impactDamage('guardrail', 1), 0);
  assert.equal(impactDamage('landing', 5), 0);
  assert.ok(impactDamage('wall', 20) > impactDamage('wall', 10));
  assert.ok(impactDamage('tyres', 20) < impactDamage('guardrail', 20));
  assert.equal(impactDamage('wall', 70), 100);
});

test('a real Rapier wall impact damages once and follows the vehicle until repaired', t => {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  t.after(() => world.free());
  const spawn = addPlane(world);
  const wall = world.createCollider(R.ColliderDesc.cuboid(12, 2, 0.5).setTranslation(0, 2, 18));
  spawn.walls = new Map([[wall.handle, 'guardrail']]);
  const session = createDrivingPhysics(world, 'r34', spawn);
  const impacts = [];
  for (let i = 0; i < 170; i++) {
    session.step({throttle: 1});
    if (session.impact) impacts.push(session.impact);
  }
  assert.equal(impacts.length, 1);
  assert.equal(impacts[0].type, 'guardrail');
  assert.ok(session.damage > 5);
  const damage = session.damage;
  session.reset();
  assert.equal(session.damage, damage);
  session.changeCar('g63');
  assert.equal(session.damage, 0);
  session.changeCar('r34');
  assert.equal(session.damage, damage);
  session.repair();
  assert.equal(session.damage, 0);
});
