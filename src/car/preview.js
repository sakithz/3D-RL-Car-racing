import R from '@dimforge/rapier3d-compat';
import { GridHelper, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { PHYSICS } from '../config.js';
import { addPlane, addSpa } from '../physics/carSurfaces.js';
import { createVehicle } from '../physics/vehicle.js';
import { createWorldOwner } from '../physics/worldOwner.js';
import { loadCarModel } from './model.js';

// A stationary suspension test for inspecting the car without driving controls.
export async function previewCar(viewer, track, id) {
  await R.init();
  const owner = createWorldOwner(R, { x: 0, y: -9.81, z: 0 }, { timeStepSeconds: PHYSICS.timeStepSeconds });
  const { world } = owner;
  const spawn = track ? addSpa(world, track) : addPlane(world);
  if (!track) {
    const floor = new Mesh(new PlaneGeometry(200, 200), new MeshStandardMaterial({ color: 0x46505b }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.005;
    viewer.scene.add(floor, new GridHelper(200, 200, 0x8494a7, 0x596877));
  }
  const car = createVehicle(world, id, spawn);
  const view = await loadCarModel(car);
  for (let i = 0; i < 120; i++) {
    car.update({ brake: 1 });
    world.step();
  }
  view.sync();
  viewer.scene.add(view.root);
  viewer.focusCar(view.root);
  owner.dispose();
}
