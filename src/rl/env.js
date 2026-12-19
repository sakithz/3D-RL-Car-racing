/**
 * Headless training environment on Spa: no rendering, no audio, no DOM.
 *
 * createEnv(config) is async (Rapier must be initialised first) and resolves to an env:
 *   env.reset(options)           starts an episode and returns the first state.
 *   env.step(controls)           advances ONE physics tick with { steering, throttle, brake }; returns the state.
 *   env.stepMany(controls, n)    advances up to n ticks with the same controls; returns
 *                                { state, terminated, truncated, ticks } for the last tick run. The state's
 *                                wallHit is true if an impact happened on any of those ticks.
 *   env.state()                  the most recent state, without stepping.
 *   env.snapshot()               raw position, rotation and both velocities, for checks and debugging.
 *   env.dispose()                frees the Rapier world.
 *
 * The state is a plain object (see docs/rl-env.md). Nothing in it is a Three.js or Rapier object.
 * After an episode ends (terminated or truncated), step() throws until reset() is called.
 */
import R from '@dimforge/rapier3d-compat';
import { PHYSICS, PROFILES } from '../config.js';
import { addSpa } from '../physics/carSurfaces.js';
import { createDrivingPhysics } from '../physics/drivingPhysics.js';
import { longitudinal } from '../physics/telemetry.js';
import { loadCentreline } from '../track/centreline.js';
import { createLapProgress } from '../track/lapProgress.js';
import { CONTROL_LIMITS, ENV_DEFAULTS, RESET_DEFAULTS } from './defaults.js';
import { createDistanceProgress, fromLapProgress } from './progress.js';
import { readState, yawOf } from './state.js';
import { createStartPlacer } from './startPose.js';
import { createTruncation } from './truncation.js';

const RESET_NUMBERS = ['startS', 'lateralOffset', 'headingOffset', 'speed'];

function finiteNumber(name, value) {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be a finite number, got ${value}`);
  return value;
}

function checkedControls(controls = {}) {
  const input = {};
  for (const [name, [low, high]] of Object.entries(CONTROL_LIMITS)) {
    const value = controls[name] ?? 0;
    if (!Number.isFinite(value) || value < low || value > high) {
      throw new RangeError(`${name} must be between ${low} and ${high}, got ${value}`);
    }
    input[name] = value;
  }
  return input;
}

function progressSource(kind) {
  if (kind === 'lap') return fromLapProgress(createLapProgress(loadCentreline()));
  if (kind === 'distance') return createDistanceProgress();
  throw new RangeError(`Unknown progress source "${kind}"; use "lap" or "distance"`);
}

/**
 * @param {object} config
 * @param {object} config.scene the loaded track-collision scene (a Three.js object), e.g. from tests/helpers/loadCollisionScene.js
 * @param {string} [config.profile] a key of PROFILES in src/config.js, default 'training'
 * @param {'porsche' | 'g63'} [config.car] default 'porsche'
 * @param {number} [config.seed] sensor seed, default 1
 * @param {number} [config.timeLimitS] default 120
 * @param {number} [config.noProgressWindowS] default 5
 * @param {number} [config.noProgressMetres] default 1
 * @param {'lap' | 'distance'} [config.progress] default 'lap'
 */
export async function createEnv(config = {}) {
  const settings = { ...ENV_DEFAULTS, ...config };
  if (!settings.scene) throw new TypeError('createEnv needs config.scene: the loaded track-collision scene');
  const flags = PROFILES[settings.profile];
  if (!flags) throw new RangeError(`Unknown profile "${settings.profile}"; use one of ${Object.keys(PROFILES).join(', ')}`);
  const progress = progressSource(settings.progress);

  await R.init();
  const dt = flags.timeStepSeconds;
  const world = new R.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
  world.timestep = dt;
  let sim;
  let placeOnRoad;
  try {
    const spawn = addSpa(world, settings.scene, { lamps: flags.lamps });
    sim = createDrivingPhysics(world, settings.car, spawn, { ...flags, seed: settings.seed });
    placeOnRoad = createStartPlacer(world, spawn.groundSurfaces);
  } catch (error) {
    world.free();
    throw error;
  }
  const limits = createTruncation({
    timeLimitS: settings.timeLimitS,
    noProgressWindowS: settings.noProgressWindowS,
    noProgressMetres: settings.noProgressMetres,
    tickSeconds: dt,
  });

  let ticks = 0;
  let ended = true;
  let last = null;
  let disposed = false;

  function assertLive() {
    if (disposed) throw new Error('The environment has been disposed');
  }

  function progressSample() {
    const body = sim.car.body;
    const p = body.translation();
    return {
      x: p.x,
      z: p.z,
      headingRad: yawOf(body.rotation()),
      speed: longitudinal(body).forward,
      dt,
    };
  }

  function reset(options = {}) {
    assertLive();
    const o = { ...RESET_DEFAULTS, ...options };
    for (const name of RESET_NUMBERS) finiteNumber(name, o[name]);
    const seed = options.seed ?? settings.seed;
    const pose = placeOnRoad(o);
    sim.restart(pose, seed);
    const body = sim.car.body;
    // Speed is set after the suspension has settled, so the settling brake does not slow it. It runs
    // along the chassis heading as it is after settling, which can differ slightly from the pose's.
    const heading = yawOf(body.rotation());
    body.setLinvel({ x: o.speed * Math.sin(heading), y: 0, z: o.speed * Math.cos(heading) }, true);
    const at = body.translation();
    progress.reset(o.startS, { x: at.x, z: at.z });
    limits.reset();
    ticks = 0;
    ended = false;
    last = readState(sim, { simTime: 0, progressM: 0, terminated: false, truncated: false, reason: null });
    return last;
  }

  function step(controls) {
    assertLive();
    if (ended) throw new Error('The episode has ended. Call reset() before step().');
    sim.step(checkedControls(controls));
    ticks += 1;
    const progressM = progress.getProgress(progressSample());
    const terminated = sim.termination !== null;
    const truncationReason = terminated ? null : limits.update({ ticks, progressM });
    const reason = sim.termination ?? truncationReason;
    ended = reason !== null;
    last = readState(sim, {
      simTime: ticks * dt,
      progressM,
      terminated,
      truncated: !terminated && truncationReason !== null,
      reason,
    });
    return last;
  }

  function stepMany(controls, count) {
    if (!Number.isInteger(count) || count < 0) throw new RangeError(`ticks must be a whole number of 0 or more, got ${count}`);
    let terminated = false;
    let truncated = false;
    let wallHit = false;
    let ran = 0;
    let state = currentState();
    while (ran < count && !terminated && !truncated) {
      state = step(controls);
      ran += 1;
      terminated = state.terminated;
      truncated = state.truncated;
      wallHit ||= state.wallHit;
    }
    // An impact is reported on one tick only. A decision reports it if it happened on any of its ticks.
    if (wallHit && !state.wallHit) state = { ...state, wallHit };
    return { state, terminated, truncated, ticks: ran };
  }

  function currentState() {
    if (!last) throw new Error('Call reset() before reading the state');
    return last;
  }

  function snapshot() {
    assertLive();
    const body = sim.car.body;
    const p = body.translation();
    const q = body.rotation();
    const v = body.linvel();
    const w = body.angvel();
    return {
      position: { x: p.x, y: p.y, z: p.z },
      rotation: { x: q.x, y: q.y, z: q.z, w: q.w },
      linearVelocity: { x: v.x, y: v.y, z: v.z },
      angularVelocity: { x: w.x, y: w.y, z: w.z },
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    world.free();
  }

  return Object.freeze({
    profile: settings.profile,
    timeStepSeconds: dt,
    reset,
    step,
    stepMany,
    state: currentState,
    snapshot,
    dispose,
  });
}
