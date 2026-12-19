import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS, PROFILES, ROLLOVER } from '../src/config.js';
import { addPlane, addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createStartPlacer } from '../src/rl/startPose.js';
import { spaLamps } from '../src/track/roadLamps.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

await R.init();
const scene = await loadCollisionScene();

function makeWorld(t) {
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  t.after(() => world.free());
  return world;
}

test('the training profile sets the documented flags, and the human profile keeps the game as it was', () => {
  assert.deepEqual(PROFILES.training, {
    training: true, assists: false, lamps: false, damage: false, tyreWear: false, fixedGrip: true,
    timeStepSeconds: 1 / 60,
  });
  assert.deepEqual(PROFILES.human, {
    training: false, assists: true, lamps: true, damage: true, tyreWear: true, fixedGrip: false,
    timeStepSeconds: 1 / 60,
  });
  assert.ok(ROLLOVER.uprightMin > 0 && ROLLOVER.uprightMin < 1);
});

test('the training profile builds Spa with no lamp posts, and the game keeps them', (t) => {
  const withLamps = addSpa(makeWorld(t), scene);
  assert.equal(withLamps.lamps.lamps.length, spaLamps.length);
  const bare = addSpa(makeWorld(t), scene, { lamps: PROFILES.training.lamps });
  assert.equal(bare.lamps, null);
  assert.equal([...bare.walls.values()].includes('lamp'), false);
});

test('tyre wear builds up for the game and stays at zero in training', (t) => {
  for (const [name, expectWear] of [['human', true], ['training', false]]) {
    const world = makeWorld(t);
    const spawn = addSpa(world, scene, { lamps: PROFILES[name].lamps });
    const sim = createDrivingPhysics(world, 'porsche', spawn, { ...PROFILES[name] });
    for (let i = 0; i < 900; i++) sim.step({ steering: 0.5, throttle: 1 });
    const wear = sim.car.tyres.map(tyre => tyre.wear);
    if (expectWear) assert.ok(wear.some(value => value > 0), `${name} tyres wear: ${wear}`);
    else assert.deepEqual(wear, [0, 0, 0, 0], `${name} tyres do not wear`);
  }
});

test('fixed grip ignores tyre temperature in training, and the game still feels the cold', (t) => {
  const slipAfterOneTick = (name, temperatureC) => {
    const world = makeWorld(t);
    const spawn = addPlane(world);
    const sim = createDrivingPhysics(world, 'porsche', spawn, { ...PROFILES[name] });
    for (const tyre of sim.car.tyres) tyre.temperatureC = temperatureC;
    sim.step({ throttle: 0.2 });
    return sim.car.controller.wheelFrictionSlip(0);
  };
  assert.equal(slipAfterOneTick('training', 0), slipAfterOneTick('training', 20));
  assert.ok(slipAfterOneTick('human', 0) < slipAfterOneTick('human', 20));
});

test('a wall hit is reported without damage in training, and adds damage in the game', (t) => {
  const hitWall = (name) => {
    const world = makeWorld(t);
    const spawn = addSpa(world, scene, { lamps: PROFILES[name].lamps });
    const sim = createDrivingPhysics(world, 'porsche', spawn, { ...PROFILES[name] });
    const pose = createStartPlacer(world, spawn.groundSurfaces)({ startS: 0, lateralOffset: -3, headingOffset: -0.6 });
    sim.restart(pose);
    const heading = pose.yaw;
    sim.car.body.setLinvel({ x: 25 * Math.sin(heading), y: 0, z: 25 * Math.cos(heading) }, true);
    let wallHit = false;
    for (let i = 0; i < 120 && !wallHit; i++) {
      const outcome = sim.step({ steering: 1, throttle: 1 });
      if (outcome === 'terminated') break;
      wallHit = Boolean(sim.impact && sim.impact.type !== 'landing');
    }
    return { wallHit, damage: sim.damage };
  };
  const training = hitWall('training');
  assert.equal(training.wallHit, true);
  assert.equal(training.damage, 0);
  assert.ok(hitWall('human').damage > 0);
});
