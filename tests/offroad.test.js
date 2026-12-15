import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { ASSET_PATHS, GRIP, PHYSICS, SAFETY, TRACK } from '../src/config.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { SHAPE, runDropTest } from '../src/physics/collisionTest/dropTest.js';
import { OUTCOME, runFastObjectTest } from '../src/physics/collisionTest/fastObjectTest.js';
import { selectOffroadDropPoints, selectOffroadRuns } from '../src/physics/collisionTest/offroadPoints.js';
import { OFFROAD_TEST } from '../src/physics/collisionTest/testSettings.js';
import { collectTriangles, createSurfaceIndex } from '../src/physics/collisionTest/surfaceQuery.js';
import { createTrackWorld } from '../src/physics/collisionTest/trackWorld.js';
import { ASPHALT, COLLISION_GROUP, GROUND_GROUPS, OFFROAD_SURFACE, surfaceOf } from '../src/track/collisionGroups.js';
import { catchAllTop, createRoadDistance, isLost, respawnIfLost } from '../src/track/respawnRule.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

await R.init();
const scene = await loadCollisionScene();
const triangles = collectTriangles(scene);

test('surface names come from the collision node names', () => {
  assert.equal(surfaceOf('offroad/grass/Object_21'), OFFROAD_SURFACE.GRASS);
  assert.equal(surfaceOf('offroad/gravel/Object_15'), OFFROAD_SURFACE.GRAVEL);
  assert.equal(surfaceOf('offroad/kerb/Object_17'), OFFROAD_SURFACE.KERB);
  assert.equal(surfaceOf('road/Object_25'), ASPHALT);
  assert.equal(surfaceOf('pit-lane/Object_24'), ASPHALT);
  assert.equal(surfaceOf('wall/Object_7'), COLLISION_GROUP.WALL);
  assert.equal(surfaceOf('mystery/Object_1'), null);
});

test('every barrier mesh is a solid wall collider with no distance cutoff', async () => {
  const manifest = JSON.parse(await readFile('tools/config/collisionManifest.json', 'utf8'));
  const wallNodes = new Set(triangles.filter((t) => t.group === COLLISION_GROUP.WALL).map((t) => t.node));
  for (const node of ['Object_4', 'Object_5', 'Object_6', 'Object_7', 'Object_69']) {
    const entry = manifest.meshes.find((item) => item.node === node);
    assert.equal(entry.role, 'collision', node);
    assert.equal(entry.group, COLLISION_GROUP.WALL, node);
    assert.equal(entry.nearRoadMetres, undefined, node);
    assert.ok(wallNodes.has(`wall/${node}`), `missing wall collider ${node}`);
  }
});

test('grip table holds the placeholder ratios against asphalt', () => {
  assert.deepEqual(GRIP, { asphalt: 1, kerb: 0.9, grass: 0.5, gravel: 0.35 });
});

test('the respawn distance equals the off-road limit in the collision manifest', async () => {
  const manifest = JSON.parse(await readFile('tools/config/collisionManifest.json', 'utf8'));
  const offroad = manifest.meshes.filter((entry) => entry.group === COLLISION_GROUP.OFFROAD);
  assert.equal(offroad.length, 15);
  for (const entry of offroad) assert.equal(entry.nearRoadMetres, SAFETY.maxRoadDistanceMetres, entry.material);
});

test('the respawn rule: lost below the catch-all, on the catch-all, or far from the road; airborne is not lost', () => {
  const floorY = catchAllTop(10);
  const fine = { y: 12, floorY, onCatchAll: false, roadDistance: 0 };
  assert.equal(isLost(fine), false);
  assert.equal(isLost({ ...fine, y: 40 }), false, 'in the air above the road');
  assert.equal(isLost({ ...fine, y: floorY - 0.1 }), true, 'below the catch-all');
  assert.equal(isLost({ ...fine, onCatchAll: true }), true, 'resting on the catch-all');
  assert.equal(isLost({ ...fine, roadDistance: SAFETY.maxRoadDistanceMetres + 0.1 }), true, 'too far from the road');
  assert.equal(isLost({ ...fine, roadDistance: SAFETY.maxRoadDistanceMetres }), false, 'at the limit is still fine');
});

test('respawnIfLost uses the tracker reset and returns its pose only when lost', () => {
  const pose = { position: [1, 2], heading: [0, 1] };
  let resets = 0;
  const tracker = { resetToLastCheckpoint: () => ((resets += 1), pose) };
  const fine = { y: 12, floorY: catchAllTop(10), onCatchAll: false, roadDistance: 0 };
  assert.equal(respawnIfLost(tracker, fine), null);
  assert.equal(resets, 0);
  assert.equal(respawnIfLost(tracker, { ...fine, onCatchAll: true }), pose);
  assert.equal(resets, 1);
});

test('the road distance is zero on the road and Infinity beyond the limit', () => {
  const road = [
    [
      [0, 0, 0],
      [10, 0, 0],
      [10, 0, 10],
    ],
  ];
  const distance = createRoadDistance(road);
  assert.equal(distance(5, 5), 0);
  assert.equal(distance(10 + SAFETY.maxRoadDistanceMetres + 1, 5), Infinity);
});

test('there are at least 20 off-road drop points, on grass and gravel', () => {
  const points = selectOffroadDropPoints(triangles);
  assert.ok(points.length >= 20, `only ${points.length} off-road points`);
  assert.ok(points.some((point) => point.group.endsWith('/grass')));
  assert.ok(points.some((point) => point.group.endsWith('/gravel')));
});

test('balls and boxes dropped off-road do not fall through', () => {
  const points = selectOffroadDropPoints(triangles);
  const surface = createSurfaceIndex(triangles, GROUND_GROUPS);
  for (const shape of [SHAPE.BALL, SHAPE.BOX]) {
    const world = createTrackWorld(R, scene, {});
    let rows;
    try {
      rows = runDropTest(R, world, surface, points, shape);
    } finally {
      world.free();
    }
    assert.equal(rows.length, points.length, 'every point was dropped');
    const failures = rows.filter((row) => !row.pass).map((row) => `${row.point} ${shape}: ${row.reason}`);
    assert.deepEqual(failures, [], 'nothing should fall through the off-road ground');
  }
});

test('a fast box at 60 m/s over off-road grass does not fall through', () => {
  const surface = createSurfaceIndex(triangles, GROUND_GROUPS);
  const runs = selectOffroadRuns(triangles, surface);
  assert.ok(runs.length >= 3, `only ${runs.length} flat grass runs`);
  const world = createTrackWorld(R, scene, {});
  let rows;
  try {
    rows = runFastObjectTest(R, world, surface, runs, { ccd: true, speed: OFFROAD_TEST.speed });
  } finally {
    world.free();
  }
  assert.equal(rows.length, runs.length, 'every run was fired');
  const notPassed = rows.filter((row) => row.outcome !== OUTCOME.PASSED).map((row) => `run ${row.join}: ${row.outcome}`);
  assert.deepEqual(notPassed, [], 'every run should reach the end without falling');
});

test('the ground probe reports the surface under a ball on road, kerb and grass', () => {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  try {
    const { groundSurfaces } = addSpa(world, scene);
    const centreOfKind = (group, surfaceName) => {
      const hit = triangles.find((triangle) => triangle.group === group && (!surfaceName || triangle.surface === surfaceName));
      assert.ok(hit, `no ${group} ${surfaceName ?? ''} triangle`);
      return [0, 1, 2].map((k) => (hit.a[k] + hit.b[k] + hit.c[k]) / 3);
    };
    const probes = [
      ['road', centreOfKind(COLLISION_GROUP.ROAD), ASPHALT],
      ['kerb', centreOfKind(COLLISION_GROUP.OFFROAD, OFFROAD_SURFACE.KERB), OFFROAD_SURFACE.KERB],
      ['grass', centreOfKind(COLLISION_GROUP.OFFROAD, OFFROAD_SURFACE.GRASS), OFFROAD_SURFACE.GRASS],
    ];
    for (const [label, [x, y, z], expected] of probes) {
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y + 2, z));
      world.createCollider(R.ColliderDesc.ball(0.3), body);
      for (let i = 0; i < 180; i++) world.step();
      const at = body.translation();
      const hit = world.castRay(
        new R.Ray({ x: at.x, y: at.y, z: at.z }, { x: 0, y: -1, z: 0 }),
        50,
        true,
        R.QueryFilterFlags.ONLY_FIXED,
      );
      assert.ok(hit, `${label}: nothing under the ball`);
      assert.equal(groundSurfaces.get(hit.collider.handle), expected, `${label} surface`);
    }
  } finally {
    world.free();
  }
});

test('the catch-all lies below the lowest collision vertex and the track scale is unchanged', async () => {
  assert.equal(TRACK.metresPerSourceUnit, 0.174);
  const lowest = Math.min(...triangles.flatMap((triangle) => [triangle.a[1], triangle.b[1], triangle.c[1]]));
  assert.ok(catchAllTop(lowest) < lowest - SAFETY.catchAllDepthMetres + 1e-9);
  assert.ok(ASSET_PATHS.processedCollision.endsWith('.glb'));
});
