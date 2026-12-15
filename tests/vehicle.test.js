import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import R from '@dimforge/rapier3d-compat';
import { ASSET_PATHS, PHYSICS } from '../src/config.js';
import { createVehicle } from '../src/physics/vehicle.js';
import { bindCarModel } from '../src/car/model.js';
import { addPlane, addSpa } from '../src/physics/carSurfaces.js';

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
for (const id of ['r34', 'g63']) {
  test(id + ' matches measured geometry, accelerates, steers, stops and resets', async (t) => {
    const world = makeWorld(t);
    const car = createVehicle(world, id, addPlane(world));
    const view = bindCarModel(await geometryOnly('assets/cars/' + id + '.glb'), car);
    const size = new Box3().setFromObject(view.root, true).getSize(new Vector3());
    const { width, height, length } = car.spec;
    assert.ok(size.distanceTo(new Vector3(width, height, length)) < 0.001, JSON.stringify(size));
    drive(world, car, 60, {});
    drive(world, car, 120, { throttle: 1 });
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
  test(id + ' climbs the Spa straight', { skip: !existsSync(ASSET_PATHS.rawTrack) }, async (t) => {
    const world = makeWorld(t);
    const spawn = addSpa(world, await geometryOnly(ASSET_PATHS.rawTrack));
    const car = createVehicle(world, id, spawn);
    drive(world, car, 60, {});
    drive(world, car, 300, { throttle: 1 });
    assert.ok(car.body.translation().z - spawn.z > 40);
    assert.ok(car.body.translation().y - spawn.y > 2);
  });
}
