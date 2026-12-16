import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import R from '@dimforge/rapier3d-compat';
import { ASSET_PATHS, PHYSICS, SAFETY } from '../src/config.js';
import { createVehicle, tuning } from '../src/physics/vehicle.js';
import { bindCarModel } from '../src/car/model.js';
import { addPlane, addSpa } from '../src/physics/carSurfaces.js';
import { addSpaAtFormerStart } from './helpers/formerStart.js';

await R.init();
async function geometryOnly(path) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(path);
  doc
    .getRoot()
    .listTextures()
    .forEach((t) => t.dispose());
  const bytes = await io.writeBinary(doc);
  return (await new GLTFLoader().parseAsync(bytes.slice().buffer, '')).scene;
}

function makeWorld(t) {
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  t.after(() => world.free());
  return world;
}
function drive(world, car, steps, input) {
  for (let i = 0; i < steps; i++) {
    car.update(input);
    world.step();
    const q = car.body.rotation();
    assert.ok(1 - 2 * (q.x * q.x + q.z * q.z) > 0.95, 'stays upright');
  }
  for (let i = 0; i < 4; i++) assert.ok(car.controller.wheelIsInContact(i), 'grounded wheel ' + i);
}
for (const id of ['porsche', 'g63']) {
  test(id + ' matches measured geometry, accelerates, steers, stops and resets', async (t) => {
    const world = makeWorld(t);
    const car = createVehicle(world, id, addPlane(world));
    const view = bindCarModel(await geometryOnly('assets/cars/' + id + '.glb'), car);
    const body = new Box3();
    view.root.traverse((node) => {
      if (node.isMesh) body.union(new Box3().setFromObject(node, true));
    });
    const size = body.getSize(new Vector3());
    const { width, height, length } = car.spec;
    assert.ok(size.distanceTo(new Vector3(width, height, length)) < 0.001, JSON.stringify(size));
    assert.ok(view.steeringWheel.children.some(part => part.geometry.index.count > 0));
    for (const direction of [-1, 1]) {
      car.reset();
      car.updateSteering(direction);
      view.sync();
      assert.equal(Math.sign(view.steeringWheel.quaternion.z), direction);
    }
    car.reset();
    drive(world, car, 60, {});
    view.capture();
    const start = car.body.translation();
    drive(world, car, 1, { throttle: 1 });
    view.sync(0.5);
    assert.ok(Math.abs(view.root.position.z - (start.z + car.body.translation().z) / 2) < 1e-7);
    drive(world, car, 119, { throttle: 1 });
    assert.ok(car.body.translation().z > 8);
    drive(world, car, 120, { throttle: 1, steering: 1 });
    assert.ok(car.body.translation().x < -8);
    view.sync();
    assert.ok(view.wheels[0].rotation.y < 0 && view.wheels[0].rotation.x > 1);
    drive(world, car, 180, { brake: 1 });
    assert.ok(Math.abs(car.controller.currentVehicleSpeed()) < 0.15);
    car.reset();
    assert.equal(car.body.translation().z, 0);
    drive(world, car, 120, { throttle: 1, steering: -1 });
    assert.ok(car.body.translation().x > 1);
  });
  test(id + ' climbs the Spa straight', async (t) => {
    const world = makeWorld(t);
    const spawn = addSpaAtFormerStart(world, await geometryOnly(ASSET_PATHS.processedCollision));
    const car = createVehicle(world, id, spawn);
    drive(world, car, 60, {});
    drive(world, car, 300, { throttle: 1 });
    assert.ok(car.body.translation().z - spawn.z > 40);
    assert.ok(car.body.translation().y - spawn.y > 2);
  });
}

/** A point near `from` that is further than the respawn limit from the road. */
function findPointBeyondRoadLimit(spawn, from) {
  for (let radius = 20; radius <= 300; radius += 10) {
    for (let angle = 0; angle < 360; angle += 30) {
      const x = from.x + radius * Math.cos((angle * Math.PI) / 180);
      const z = from.z + radius * Math.sin((angle * Math.PI) / 180);
      if (spawn.roadDistance(x, z) > SAFETY.maxRoadDistanceMetres + 1) return { x, z };
    }
  }
  throw new Error('No point beyond the respawn limit near the car');
}

test('Spa hill hold, moving car switch and off-road recovery', async (t) => {
  const world = makeWorld(t);
  const spawn = addSpaAtFormerStart(world, await geometryOnly(ASSET_PATHS.processedCollision));
  const session = createDrivingPhysics(world, 'porsche', spawn);
  const idle = { throttle: 0 };
  const go = { throttle: 1 };
  const start = session.car.body.translation();
  for (let i = 0; i < 600; i++) session.step(idle);
  assert.deepEqual(session.car.body.translation(), start);
  for (let i = 0; i < 100; i++) assert.equal(session.step(go), 'advanced');
  const velocity = session.car.body.linvel();
  assert.ok(velocity.z > 5);
  const before = session.car.body.translation();
  const bodyCount = world.bodies.len();
  session.checkpoint();
  session.changeCar('g63');
  assert.equal(world.bodies.len(), bodyCount);
  assert.equal(session.car.body.translation().x, before.x);
  assert.ok(Math.abs(session.car.body.linvel().z - velocity.z) < 0.1);
  for (let i = 0; i < 30; i++) assert.equal(session.step(go), 'advanced');
  // Driving onto the grass is allowed: steering off the road must not recover the car.
  for (let i = 0; i < 180; i++) assert.equal(session.step({ ...go, steering: 1 }), 'advanced');
  // Then put the car beyond the respawn limit from the road: that must recover it.
  const here = session.car.body.translation();
  const far = findPointBeyondRoadLimit(spawn, here);
  session.car.body.setTranslation({ x: far.x, y: here.y + 2, z: far.z }, true);
  let result;
  for (let i = 0; i < 300 && result !== 'recovered'; i++) result = session.step(go);
  assert.equal(result, 'recovered');
  const restored = session.car.body.translation();
  assert.ok(Math.abs(restored.z - before.z) < 0.5);
  assert.equal(session.step(go), 'parked');
  assert.deepEqual(session.car.body.translation(), restored);
  session.step(idle);
  assert.equal(session.step(go), 'advanced');
  assert.ok(session.car.body.linvel().z > 0);
  for (let i = 0; i < 60; i++) session.step(go);
  for (let i = 0; i < 180; i++) session.step(idle);
  assert.equal(session.step(idle), 'parked');
  assert.equal(session.car.body.linvel().z, 0);
});

for (const id of ['porsche', 'g63']) {
  test(id + ' uses a tighter inside turn, front brake bias and speed-dependent drag', (t) => {
    const world = makeWorld(t);
    const car = createVehicle(world, id);
    const { controller, body } = car;
    car.update({ steering: 1, brake: 1 });
    assert.ok(Math.abs(controller.wheelSteering(1)) > Math.abs(controller.wheelSteering(0)));
    assert.equal(controller.wheelSteering(2), 0);
    assert.equal(controller.wheelBrake(0), 0, 'airborne tyre has no braking traction');
    // Isolate air resistance from suspension, damping and tyre contact.
    world.step();
    function speedLoss(speed) {
      body.setLinvel({ x: 0, y: 0, z: speed }, true);
      car.update();
      return speed - body.linvel().z;
    }
    const low = speedLoss(10);
    assert.ok(low > 0);
    assert.ok(Math.abs(speedLoss(20) / low - 4) < 0.01);
    addPlane(world);
    car.reset();
    drive(world, car, 120, {});
    car.update({ brake: 1 });
    assert.ok(controller.wheelBrake(0) > controller.wheelBrake(2));
    body.setLinvel({ x: 0, y: 0, z: 50 }, true);
    drive(world, car, 16, { throttle: 1 });
    body.setLinvel({ x: 0, y: 0, z: 50 }, true);
    car.update({ throttle: 1 });
    const force = [0, 1, 2, 3].reduce((sum, i) => sum + controller.wheelEngineForce(i), 0);
    assert.ok(force > 0);
    assert.ok(force * 50 <= tuning[id].wheelPowerW + 1);
  });
}

test('parked vehicle swaps keep all four tyres visible and grounded after reset', async t => {
  const world = makeWorld(t);
  const spawn = addSpaAtFormerStart(world, await geometryOnly(ASSET_PATHS.processedCollision));
  const session = createDrivingPhysics(world, 'porsche', spawn);
  for (const id of ['g63', 'porsche']) {
    const car = session.changeCar(id);
    const view = bindCarModel(await geometryOnly('assets/cars/' + id + '.glb'), car);
    assert.ok(car.body.mass() > 0);
    function check() {
      view.capture();
      view.sync();
      view.root.updateMatrixWorld(true);
      view.wheels.forEach((wheel, i) => {
        assert.ok(car.controller.wheelIsInContact(i));
        assert.ok(Number.isFinite(car.controller.wheelRotation(i)));
        const tyre = wheel.getObjectByName(car.spec.wheels[i].meshes[0]);
        const bottom = new Box3().setFromObject(tyre, true).min.y;
        assert.ok(Math.abs(bottom - car.controller.wheelContactPoint(i).y) < 0.015);
      });
    }
    check();
    for (let i = 0; i < 45; i++) session.step({throttle: 1});
    assert.ok(car.body.linvel().z > 1);
    check();
    session.reset();
    check();
  }
});

test('loose surfaces reduce acceleration and grip and increase coasting losses', t => {
  const results = [];
  for (const surface of ['asphalt', 'kerb', 'grass', 'gravel']) {
    const world = makeWorld(t);
    const spawn = addPlane(world);
    for (const handle of spawn.groundSurfaces.keys()) spawn.groundSurfaces.set(handle, surface);
    const car = createVehicle(world, 'porsche', spawn);
    drive(world, car, 60, {});
    assert.deepEqual(car.surfaces, Array(4).fill(surface));
    drive(world, car, 90, { throttle: 1 });
    const speed = car.body.linvel().z;
    car.body.setLinvel({ x: 0, y: 0, z: 10 }, true);
    drive(world, car, 30, {});
    results.push([speed, car.body.linvel().z, car.controller.wheelFrictionSlip(0)]);
  }
  for (let i = 1; i < results.length; i++) {
    assert.ok(results[i].every((value, j) => value < results[i-1][j]), JSON.stringify(results));
  }
});

test('steering eases into turns and limits lock at speed', t => {
  const world = makeWorld(t);
  const car = createVehicle(world, 'g63', addPlane(world));
  drive(world, car, 60, {});
  drive(world, car, 1, { steering: 1 });
  const initial = Math.abs(car.controller.wheelSteering(1));
  drive(world, car, 45, { steering: 1 });
  const low = Math.abs(car.controller.wheelSteering(1));
  assert.ok(initial < 0.04 && low > 0.45);
  car.reset();
  drive(world, car, 60, {});
  car.body.setLinvel({ x: 0, y: 0, z: 35 }, true);
  drive(world, car, 15, { steering: 1 });
  assert.ok(Math.abs(car.controller.wheelSteering(1)) < low / 5);
});

test('Spa grass transition and guardrail impact register with the real collision mesh', async t => {
  const world = makeWorld(t);
  const spawn = addSpaAtFormerStart(world, await geometryOnly(ASSET_PATHS.processedCollision));
  const session = createDrivingPhysics(world, 'g63', spawn);
  let mixed = false;
  let impact;
  for (let i = 0; i < 260 && !impact; i++) {
    session.step({ throttle: 1, steering: i > 120 ? 1 : 0 });
    const { surfaces } = session.car;
    if (surfaces.includes('grass') && surfaces.includes('asphalt')) mixed = true;
    impact = session.impact;
  }
  assert.ok(mixed);
  assert.equal(impact?.type, 'guardrail');
  assert.ok(session.damage > 5);
});

for (const id of ['porsche', 'g63']) {
  test(id + ' collision dents the front, survives rebinding and repairs the original mesh', async t => {
    const world = makeWorld(t);
    const spawn = addPlane(world);
    const wall = world.createCollider(R.ColliderDesc.cuboid(12, 2, 0.5).setTranslation(0, 2, 18));
    spawn.walls = new Map([[wall.handle, 'wall']]);
    const session = createDrivingPhysics(world, id, spawn);
    const model = await geometryOnly('assets/cars/' + id + '.glb');
    const panels = new Map();
    const view = bindCarModel(model, session.car, panels);
    const tyre = view.wheels[0].children[0];
    const tyreGeometry = tyre.geometry;
    for (let i = 0; i < 220 && !session.impact; i++) session.step({ throttle: 1 });
    assert.ok(session.impact.point.z > 2);
    assert.ok(session.impact.outward.z > 0.95);
    view.bodyDamage.dent(session.impact);
    while (view.bodyDamage.flush());
    assert.equal(tyre.geometry, tyreGeometry);
    assert.ok(panels.size > 0);
    let maxCrush = 0;
    for (const [name, panel] of panels) {
      const part = view.root.getObjectByName(name);
      part.updateWorldMatrix(true, false);
      const original = panel.source.attributes.position;
      const dented = panel.geometry.attributes.position;
      for (let i = 0; i < original.count; i++) {
        const a = new Vector3().fromBufferAttribute(original, i).applyMatrix4(part.matrixWorld);
        const b = new Vector3().fromBufferAttribute(dented, i).applyMatrix4(part.matrixWorld);
        if (a.z < 0) assert.ok(a.distanceTo(b) < 0.0001);
        maxCrush = Math.max(maxCrush, a.z - b.z);
      }
    }
    assert.ok(maxCrush > 0.06 && maxCrush <= 0.551, 'crush in metres ' + maxCrush);
    const [name, affected] = panels.entries().next().value;
    session.reset();
    const restoredView = bindCarModel(model, session.car, panels);
    const part = restoredView.root.getObjectByName(name);
    assert.equal(part.geometry, affected.geometry);
    restoredView.bodyDamage.repair();
    assert.equal(part.geometry, affected.source);
    assert.equal(part.material, affected.paint);
    assert.equal(panels.size, 0);
  });
}

for (const id of ['porsche', 'g63']) {
  test(id + ' can launch and keep accelerating at 100 km/h on loose ground', t => {
    for (const surface of ['grass', 'gravel']) {
      const world = makeWorld(t);
      const spawn = addPlane(world);
      const car = createVehicle(world, id, spawn);
      drive(world, car, 60, {});
      for (const handle of spawn.groundSurfaces.keys()) spawn.groundSurfaces.set(handle, surface);
      drive(world, car, 300, { throttle: 1 });
      assert.ok(car.body.linvel().z * 3.6 > 40, surface + ' launch');
      for (const handle of spawn.groundSurfaces.keys()) spawn.groundSurfaces.set(handle, 'asphalt');
      car.body.setLinvel({ x: 0, y: 0, z: 100 / 3.6 }, true);
      drive(world, car, 1, { throttle: 1 });
      const entrySpeed = car.body.linvel().z;
      for (const handle of spawn.groundSurfaces.keys()) spawn.groundSurfaces.set(handle, surface);
      drive(world, car, 180, { throttle: 1 });
      assert.deepEqual(car.surfaces, Array(4).fill(surface));
      assert.ok(car.body.linvel().z > entrySpeed, surface + ' transition');
    }
  });
}

for (const id of ['porsche', 'g63']) {
  test(id + ' training coasts, accepts full steering at speed and stops on rollover', t => {
    const world = makeWorld(t);
    const sim = createDrivingPhysics(world, id, addPlane(world), { training: true });
    const { body, controller } = sim.car;
    body.setLinvel({ x: 0, y: 0, z: 30 }, true);
    for (let i = 0; i < 60; i++) assert.equal(sim.step({}), 'advanced');
    assert.equal(controller.wheelBrake(0), 0);
    assert.ok(body.linvel().z > 29 && body.linvel().z < 30);
    for (let i = 0; i < 20; i++) sim.step({ steering: 1 });
    assert.ok(Math.abs(controller.wheelSteering(1)) > 0.25);
    body.setTranslation({ x: 0, y: 4, z: 40 }, true);
    body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    assert.equal(sim.step({}), 'terminated');
    assert.equal(sim.termination, 'rollover');
    const final = body.translation();
    assert.ok(final.z > 39);
    assert.equal(sim.step({ throttle: 1 }), 'terminated');
    assert.deepEqual(body.translation(), final);
    sim.reset();
    assert.equal(sim.termination, null);
    assert.equal(sim.step({}), 'advanced');
  });
}

test('training on Spa ends off-map without teleporting to a checkpoint', async t => {
  const world = makeWorld(t);
  const spawn = addSpaAtFormerStart(world, await geometryOnly(ASSET_PATHS.processedCollision));
  const sim = createDrivingPhysics(world, 'porsche', spawn, { training: true });
  for (let i = 0; i < 100; i++) assert.equal(sim.step({ throttle: 1 }), 'advanced');
  assert.ok(sim.car.body.translation().z > spawn.z + 4);
  sim.car.body.setTranslation({ x: spawn.x, y: spawn.floorY - 10, z: spawn.z }, true);
  assert.equal(sim.step({}), 'terminated');
  assert.equal(sim.termination, 'off-map');
  assert.ok(sim.car.body.translation().y < spawn.floorY);
});
