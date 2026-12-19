import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import R from '@dimforge/rapier3d-compat';
import { ASSET_PATHS, PHYSICS } from '../src/config.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import manifest from '../tools/config/collisionManifest.json' with { type: 'json' };
import { worldTriangles } from '../tools/lib/worldTriangles.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

test('all visible road, pit and kerb triangles have ground, and every wall mesh matches the visual track', async () => {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const visual = await io.read(ASSET_PATHS.processedTrack);
  const collision = await io.read(ASSET_PATHS.processedCollision);
  const nodes = new Map(visual.getRoot().listNodes().map(node => [node.getName(), node]));
  const ground = new Set();
  const key = triangle => triangle.flat().join(',');
  for (const mesh of collision.getRoot().listNodes()) {
    if (!mesh.getMesh()) continue;
    const [group, name] = mesh.getName().split('/');
    if (group === 'wall') {
      assert.deepEqual(worldTriangles(mesh), worldTriangles(nodes.get(name)), name);
    } else {
      for (const triangle of worldTriangles(mesh)) ground.add(key(triangle));
    }
  }
  for (const { node, group, surface } of manifest.meshes) {
    if (group !== 'road' && group !== 'pit-lane' && surface !== 'kerb') continue;
    for (const triangle of worldTriangles(nodes.get(node))) {
      assert.ok(ground.has(key(triangle)), 'Missing ground in ' + node);
    }
  }
});

const scene = await loadCollisionScene();

async function spa(t) {
  await R.init();
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  t.after(() => world.free());
  world.timestep = PHYSICS.timeStepSeconds;
  return { world, spawn: addSpa(world, scene) };
}

test('the only additional wall colliders on Spa are lamps and the two rendered closure panels', async t => {
  const { world, spawn } = await spa(t);
  const panels = spawn.closure.map(collider => collider.handle);
  assert.equal(panels.length, 2);
  for (const [handle, type] of spawn.walls) {
    if (type === 'lamp' || panels.includes(handle)) continue;
    assert.equal(world.getCollider(handle).shapeType(), R.ShapeType.TriMesh);
  }
});

for (const id of ['g63', 'porsche']) {
  test(id + ' crosses the La Source kerb onto paved runoff before hitting the visible guardrail', async t => {
    const { world, spawn } = await spa(t);
    const sim = createDrivingPhysics(world, id, spawn);
    // Approach the grandstand across the former invisible wall at 3.1% lap progress.
    const approach = { x: 684, y: 63.49, z: -957, yaw: Math.PI / 2 };
    const speedMps = 10;
    const runoffX = 693;
    const timeoutS = 2;
    sim.reset(false, approach);
    sim.car.body.setLinvel({ x: speedMps, y: 0, z: 0 }, true);
    let crossedKerb = false;
    let onRunoff = false;
    for (let tick = 0; tick < timeoutS / PHYSICS.timeStepSeconds; tick++) {
      assert.notEqual(sim.step({ steering: 0, throttle: 0.3, brake: 0 }), 'recovered');
      if (sim.impact) break;
      crossedKerb ||= sim.car.surfaces.includes('kerb');
      onRunoff ||= sim.car.body.translation().x > runoffX && sim.car.surfaces.every(s => s === 'asphalt');
      assert.equal(sim.damage, 0);
    }
    assert.ok(crossedKerb && onRunoff);
    assert.equal(sim.impact?.type, 'guardrail');
  });
}
