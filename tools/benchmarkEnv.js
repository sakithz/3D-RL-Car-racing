// Cost of the headless training loop on Spa: steps per second, ms per reset, and ms per full world rebuild.
// Run with `npm run env:benchmark`. Numbers depend on the machine, so compare runs made on the same one.
import { pathToFileURL } from 'node:url';
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../src/config.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../src/physics/drivingPhysics.js';
import { createWorldOwner } from '../src/physics/worldOwner.js';
import { createEnv } from '../src/rl/env.js';
import { loadCollisionScene } from '../tests/helpers/loadCollisionScene.js';

export const BENCH = Object.freeze({
  stepTicks: 6000,
  warmupTicks: 300,
  resetRuns: 50,
  worldRuns: 5,
  steerRad: 0.2,
  throttle: 0.6,
  /** Long limits, so the timed run is never cut short by truncation. */
  envLimits: Object.freeze({ timeLimitS: 1000, noProgressWindowS: 1000 }),
});

const MS_PER_SECOND = 1000;
const NS_PER_MS = 1e6;

function elapsedMs(start) {
  return Number(process.hrtime.bigint() - start) / NS_PER_MS;
}

/** Runs `fn` `runs` times and returns the mean time in ms. */
function meanMs(runs, fn) {
  const start = process.hrtime.bigint();
  for (let i = 0; i < runs; i++) fn();
  return elapsedMs(start) / runs;
}

/**
 * Physics only, with the flags the game used before the profiles existed (lamps, tyre wear, the
 * game's grip). This is the baseline for the physics code: it should not have moved.
 */
async function physicsOnly(scene) {
  await R.init();
  const owner = createWorldOwner(R, { x: 0, y: -PHYSICS.gravity, z: 0 }, { timeStepSeconds: PHYSICS.timeStepSeconds });
  const { world } = owner;
  try {
    const spawn = addSpa(world, scene);
    const sim = createDrivingPhysics(world, 'porsche', spawn, { training: true });
    const drive = { steering: BENCH.steerRad, throttle: BENCH.throttle, brake: 0 };
    for (let i = 0; i < BENCH.warmupTicks; i++) sim.step(drive);
    const start = process.hrtime.bigint();
    for (let i = 0; i < BENCH.stepTicks; i++) sim.step(drive);
    return BENCH.stepTicks / (elapsedMs(start) / MS_PER_SECOND);
  } finally {
    owner.dispose();
  }
}

/** The training environment: the training profile, through the public API. */
async function environment(scene) {
  const env = await createEnv({ scene, ...BENCH.envLimits });
  const drive = { steering: BENCH.steerRad, throttle: BENCH.throttle, brake: 0 };
  env.reset({});
  env.stepMany(drive, BENCH.warmupTicks);
  env.reset({});
  const start = process.hrtime.bigint();
  const run = env.stepMany(drive, BENCH.stepTicks);
  const stepsPerSecond = run.ticks / (elapsedMs(start) / MS_PER_SECOND);
  const resetMs = meanMs(BENCH.resetRuns, () => env.reset({}));
  env.dispose();
  return { stepsPerSecond, resetMs };
}

export async function benchmark(scene) {
  const physicsOnlyStepsPerSecond = await physicsOnly(scene);
  const { stepsPerSecond, resetMs } = await environment(scene);
  // Rebuilding the whole world for each reset, for comparison with reset(). createEnv builds the
  // Rapier world, the track colliders and the car.
  const worldStart = process.hrtime.bigint();
  for (let i = 0; i < BENCH.worldRuns; i++) (await createEnv({ scene, ...BENCH.envLimits })).dispose();
  const worldRebuildMs = elapsedMs(worldStart) / BENCH.worldRuns;
  return {
    physicsOnlyStepsPerSecond,
    envStepsPerSecond: stepsPerSecond,
    envResetMs: resetMs,
    worldRebuildMs,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const scene = await loadCollisionScene();
  const numbers = await benchmark(scene);
  console.log(JSON.stringify(numbers, (key, value) => (typeof value === 'number' ? Number(value.toFixed(2)) : value), 2));
}
