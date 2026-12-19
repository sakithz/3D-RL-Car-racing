import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createEnv } from '../src/rl/env.js';
import { TERMINATION_REASON, createTermination } from '../src/rl/termination.js';
import { halfWidthsAt, loadCentreline } from '../src/track/centreline.js';
import { COLLISION_GROUP } from '../src/track/collisionGroups.js';
import { createLapProgress } from '../src/track/lapProgress.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const scene = await loadCollisionScene();

// Approach the visible La Source closure on asphalt.
const BARRIER_CHECK = Object.freeze({
  startS: 189,
  lateralOffset: 0,
  headingOffset: 0,
  speed: 16,
  throttle: 0.5,
  maxTicks: 60,
  timeLimitS: 1000,
  noProgressWindowS: 1000,
});

test('Spa edge barrier colliders share the collision groups of guardrails', async (t) => {
  await R.init();
  const world = new R.World({ x: 0, y: 0, z: 0 });
  t.after(() => world.free());
  const { walls, floorY } = addSpa(world, scene, { lamps: false });
  const guardrails = new Set();
  const edgeBarriers = new Set();
  world.forEachCollider((collider) => {
    const type = walls.get(collider.handle);
    if (type === 'guardrail') guardrails.add(collider.collisionGroups());
    // The catch-all slab is the only other cuboid in this world.
    if (collider.shapeType() !== R.ShapeType.Cuboid || collider.translation().y < floorY) return;
    assert.equal(type, COLLISION_GROUP.WALL);
    edgeBarriers.add(collider.collisionGroups());
  });
  assert.ok(guardrails.size > 0);
  assert.deepEqual(edgeBarriers, guardrails);
});

test('driving into the La Source closure reports wallHit and wall termination', async (t) => {
  const env = await createEnv({
    scene,
    timeLimitS: BARRIER_CHECK.timeLimitS,
    noProgressWindowS: BARRIER_CHECK.noProgressWindowS,
  });
  t.after(() => env.dispose());
  const lap = createLapProgress(loadCentreline());
  const termination = createTermination({ track: { halfWidthsAt } });

  let state = env.reset({
    startS: BARRIER_CHECK.startS,
    lateralOffset: BARRIER_CHECK.lateralOffset,
    headingOffset: BARRIER_CHECK.headingOffset,
    speed: BARRIER_CHECK.speed,
  });
  lap.reset(BARRIER_CHECK.startS);
  let progress = lap.update({
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt: 0,
  });
  termination.reset();
  termination.update(state, progress, 0);

  let reason = null;
  for (let tick = 0; tick < BARRIER_CHECK.maxTicks && reason === null; tick++) {
    state = env.step({ steering: 0, throttle: BARRIER_CHECK.throttle, brake: 0 });
    progress = lap.update({
      x: state.position.x,
      z: state.position.z,
      headingRad: state.yaw,
      speed: state.localVelocity.forward,
      dt: env.timeStepSeconds,
    });
    reason = termination.update(state, progress, env.timeStepSeconds);
  }

  assert.equal(state.wallHit, true, 'impact with the visible closure must set wallHit on the terminal tick');
  assert.equal(reason, TERMINATION_REASON.wallHit);
  assert.equal(reason, 'wall');
  assert.ok(state.surfaces.every((surface) => surface === 'asphalt'), `surfaces ${state.surfaces}`);
});

// The east road used to be missing from the collision mesh. Its automatic
// edge guard blocked the paved junction at x = 834.5 m, z = -560.4 m.
for (const car of ['porsche', 'g63']) {
  test(car + ' can drive across the east junction without a phantom wall', async (t) => {
    const env = await createEnv({ scene, car });
    t.after(env.dispose);
    const formerWallX = 834.5;
    const clearanceM = 5;
    const seconds = 1;
    const start = env.reset({ startS: 635.5, lateralOffset: 3, headingOffset: 1.45, speed: 8 });
    assert.ok(start.position.x < formerWallX);
    for (let i = 0; i < seconds / env.timeStepSeconds; i++) {
      const state = env.step({ steering: 0, throttle: 0.5, brake: 0 });
      assert.equal(state.wallHit, false);
      assert.equal(state.isLost, false);
      assert.ok(state.surfaces.every(surface => surface === 'asphalt'));
    }
    assert.ok(env.state().position.x > formerWallX + clearanceM);
  });
}
