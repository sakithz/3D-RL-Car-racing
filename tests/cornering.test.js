import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../src/config.js';
import { addPlane, addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { spaLamps, planeLamps, lampPost } from '../src/track/roadLamps.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';
import { addSpaAtFormerStart } from './helpers/formerStart.js';

await R.init();
const scene = await loadCollisionScene();

function makeWorld(t) {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  t.after(() => world.free());
  return world;
}

test('every visible lamp shaft has a matching breakable obstacle outside the driveable surface map', t => {
  for (const places of [spaLamps, planeLamps]) {
    const world = makeWorld(t);
    const spawn = places === spaLamps ? addSpa(world, scene) : addPlane(world);
    const posts = [...spawn.walls].filter(([, type]) => type === 'lamp');
    assert.equal(posts.length, places.length);
    assert.equal(spawn.lamps.lamps.length, places.length);
    for (const [i, [handle]] of posts.entries()) {
      const collider = world.getCollider(handle);
      const [x, y, z, yaw] = places[i];
      const p = collider.translation();
      assert.ok(Math.hypot(p.x - x, p.y - y - lampPost.collider.centreY, p.z - z) < 0.001);
      assert.ok(Math.abs(Math.abs(collider.rotation().y) - Math.abs(Math.sin(yaw / 2))) < 1e-5);
      assert.ok(Math.abs(collider.halfExtents().x * 2 - lampPost.collider.width) < 1e-6);
      assert.ok(Math.abs(collider.halfExtents().y * 2 - lampPost.collider.height) < 1e-6);
      assert.ok(!collider.isSensor() && !spawn.groundSurfaces.has(handle));
      assert.equal(spawn.lamps.lamps[i].body.bodyType(), R.RigidBodyType.Fixed);
    }
  }
});

for (const id of ['porsche', 'g63']) {
  for (const spa of [true, false]) {
    test(id + (spa ? ' breaks the first Spa post' : ' breaks a post at 180 km/h'), t => {
      const world = makeWorld(t);
      const spawn = spa ? addSpaAtFormerStart(world, scene) : addPlane(world);
      const [x, baseY, z] = spa ? spaLamps[0] : planeLamps[16];
      const lampIndex = spa ? 0 : 16;
      if (!spa) Object.assign(spawn, { x, z: z - 16 });
      spawn.yaw = Math.atan2(x - spawn.x, z - spawn.z);
      const sim = createDrivingPhysics(world, id, spawn);
      const speed = spa ? 18 : 50;
      const dx = Math.sin(spawn.yaw), dz = Math.cos(spawn.yaw);
      sim.car.body.setLinvel({ x: speed * dx, y: 0, z: speed * dz }, true);
      for (let i = 0; i < 120 && !sim.impact; i++) sim.step({ throttle: 1 });
      assert.equal(sim.impact?.type, 'lamp');
      assert.ok(sim.damage > 0 && sim.car.tyres.some(tyre => tyre.wheelDamage > 0));
      assert.ok(spawn.lamps.lamps[lampIndex].broken);
      assert.equal(spawn.lamps.pose(lampIndex).health, 0);
      // The freed post topples under gravity and lies down instead of staying upright.
      for (let i = 0; i < 240; i++) world.step();
      const pose = spawn.lamps.pose(lampIndex);
      const upY = 1 - 2 * (pose.qx * pose.qx + pose.qz * pose.qz);
      assert.ok(upY < 0.2, 'post still upright: ' + upY);
      assert.ok(pose.y - baseY + lampPost.collider.height * upY < 2);
    });
  }

  test(id + ' lamp posts bend on light hits, stop the car, and break after enough damage', t => {
    const world = makeWorld(t);
    const spawn = addPlane(world);
    const [x, , z] = planeLamps[16];
    Object.assign(spawn, { x, z: z - 5 });
    spawn.yaw = Math.atan2(x - spawn.x, z - spawn.z);
    const sim = createDrivingPhysics(world, id, spawn, { training: true });
    const dx = Math.sin(spawn.yaw), dz = Math.cos(spawn.yaw);
    sim.car.body.setLinvel({ x: 3 * dx, y: 0, z: 3 * dz }, true);
    for (let i = 0; i < 120 && !sim.impact; i++) sim.step({});
    assert.equal(sim.impact?.type, 'lamp');
    const lamp = spawn.lamps.lamps[16];
    let pose = spawn.lamps.pose(16);
    assert.ok(!lamp.broken && pose.health > 0 && pose.health < 100);
    assert.ok(1 - 2 * (pose.qx * pose.qx + pose.qz * pose.qz) < 1);
    const p = sim.car.body.translation();
    assert.ok((x - p.x) * dx + (z - p.z) * dz > 1.5);
    const result = spawn.lamps.hit({ target: lamp.collider.handle, speed: 2.4 }, sim.car.body, { x: dx, z: dz });
    assert.ok(result.broken);
    for (let i = 0; i < 240; i++) world.step();
    pose = spawn.lamps.pose(16);
    assert.ok(1 - 2 * (pose.qx * pose.qx + pose.qz * pose.qz) < 0.2);
  });

  test(id + ' responds in both directions at speed and can brake mid-turn on dry and wet roads', t => {
    const rates = [0, 1].map(wetness => {
      const world = makeWorld(t);
      const sim = createDrivingPhysics(world, id, addPlane(world), { wetness });
      sim.car.body.setLinvel({ x: 0, y: 0, z: 32 }, true);
      for (let i = 0; i < 15; i++) sim.step({ throttle: 1, steering: 1 });
      const rate = -sim.telemetry.yawRadS;
      assert.ok(rate > 0.14 && rate < 0.45);
      assert.ok(sim.car.controller.wheelSteering(0) < -0.04);
      for (let i = 0; i < 20; i++) sim.step({ throttle: 1, steering: -1 });
      assert.ok(sim.telemetry.yawRadS > 0.12);
      const speed = sim.telemetry.speedMps;
      for (let i = 0; i < 45; i++) assert.equal(sim.step({ brake: 1, steering: -1 }), 'advanced');
      assert.ok(sim.telemetry.speedMps < speed - 1);
      assert.ok(sim.telemetry.yawRadS > 0);
      return rate;
    });
    assert.ok(rates[0] > rates[1]);
  });
}

test('steering at rest moves the front wheels without releasing the parked car', t => {
  for (const id of ['porsche', 'g63']) {
    const world = makeWorld(t);
    const sim = createDrivingPhysics(world, id, addPlane(world));
    const before = sim.car.body.translation();
    for (const steering of [-1, 1]) {
      for (let i = 0; i < 100; i++) assert.equal(sim.step({ steering }), 'parked');
      assert.equal(Math.sign(sim.car.controller.wheelSteering(0)), -steering);
      assert.deepEqual(sim.car.body.translation(), before);
    }
  }
});
