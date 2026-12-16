import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import R from '@dimforge/rapier3d-compat';
import { ASSET_PATHS, PHYSICS, TRACK } from '../src/config.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createCentreline, poseAt, projectOntoCentreline } from '../src/track/checkpoints.js';
import { LAP_WAYPOINTS } from '../tools/lib/lapWaypoints.js';

await R.init();

async function setup(t) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const bytes = await io.writeBinary(await io.read(ASSET_PATHS.processedCollision));
  const scene = (await new GLTFLoader().parseAsync(bytes.slice().buffer, '')).scene;
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  t.after(() => world.free());
  const spawn = addSpa(world, scene);
  return { spawn, session: createDrivingPhysics(world, 'porsche', spawn) };
}

const line = createCentreline(
  LAP_WAYPOINTS.map(([x, z]) => [x * TRACK.metresPerSourceUnit, z * TRACK.metresPerSourceUnit]),
);

for (const repair of [false, true]) {
  test(`${repair ? 'Shift+R' : 'R'} puts the car on the nearest road, facing along the lap`, async (t) => {
    const { spawn, session } = await setup(t);
    let tried = 0;
    for (let i = 0; i < 24; i++) {
      const { position: [x, z] } = poseAt(line, (line.length * i) / 24);
      if (!Number.isFinite(spawn.roadDistance(x, z))) continue;
      tried++;
      const body = session.car.body;
      body.setTranslation({ x, y: body.translation().y, z }, true);
      const before = spawn.roadDistance(x, z);
      if (repair) session.repair();
      session.relocate();
      const p = body.translation();
      const where = `sample ${i} at ${x.toFixed(0)},${z.toFixed(0)} -> ${p.x.toFixed(0)},${p.z.toFixed(0)}`;
      assert.ok(Math.hypot(p.x - x, p.z - z) < before + 12, `close by: ${where}`);
      assert.equal(spawn.roadDistance(p.x, p.z), 0, `on asphalt: ${where}`);
      const q = body.rotation();
      const tangent = projectOntoCentreline(line, [p.x, p.z]).tangent;
      const dot = 2 * (q.x * q.z + q.w * q.y) * tangent[0] + (1 - 2 * (q.x * q.x + q.y * q.y)) * tangent[1];
      assert.ok(dot > 0.3, `faces along the lap (${dot.toFixed(2)}): ${where}`);
      assert.equal(session.step({ throttle: 1 }), 'parked', 'waits for the accelerator to be released');
    }
    assert.ok(tried >= 8, `only ${tried} usable samples`);
  });
}
