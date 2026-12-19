/** Drives the pure-pursuit bot round Spa headless and records every failure. */
import R from '@dimforge/rapier3d-compat';
import { PHYSICS } from '../../src/config.js';
import { addSpa } from '../../src/physics/carSurfaces.js';
import { createDrivingPhysics } from '../../src/physics/drivingPhysics.js';
import { createWorldOwner } from '../../src/physics/worldOwner.js';
import { halfWidthsAt, lapLength, loadCentreline, pointAt } from '../../src/track/centreline.js';
import { createLapProgress } from '../../src/track/lapProgress.js';
import { createPurePursuit, LAP_BOT } from './purePursuit.js';

export const LAP_RUN = Object.freeze({
  car: 'porsche',
  /** Further than this (m) past a road edge is a failure. */
  offTrackMarginM: 5,
  /** Gaining less than stallProgressM in stallWindowS is a failure. */
  stallWindowS: 6,
  stallProgressM: 5,
  /** After a failure the car is put back on the centreline this far (m) further on, at rest. */
  respawnAheadM: 30,
});

function removeLamps(world, spawn) {
  for (const lamp of spawn.lamps.lamps) {
    spawn.walls.delete(lamp.collider.handle);
    world.removeRigidBody(lamp.body);
  }
  world.step();
}

function carState(body) {
  const { x, z } = body.translation();
  const q = body.rotation();
  const headingRad = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  const v = body.linvel();
  return { x, z, headingRad, speed: v.x * Math.sin(headingRad) + v.z * Math.cos(headingRad) };
}

function causeOf(session, result, lastImpact) {
  if (session.termination) return session.termination === 'damage' ? `damage (${lastImpact ?? 'unknown'})` : session.termination;
  const widths = halfWidthsAt(result.s);
  const edge = result.lateralOffset > 0 ? widths.left : widths.right;
  if (Math.abs(result.lateralOffset) > edge + LAP_RUN.offTrackMarginM) return `off-track ${result.lateralOffset > 0 ? 'left' : 'right'}`;
  return null;
}

/**
 * @param {object} options
 * @param {object} options.scene collision scene (Three.js object) for addSpa
 * @param {number} options.targetSpeed m/s
 * @param {boolean} options.lamps false removes the lamp posts from this run's world
 * @param {number} [options.distanceM] stop after this much of the lap
 * @param {object} [options.flags] run-profile flags for createDrivingPhysics; default is the old bot setting (training rules, damage on)
 * @returns {Promise<{ finished: boolean, timeS: number, failures: object[], impacts: Record<string, number> }>}
 */
export async function runLap({ scene, targetSpeed, lamps, distanceM = lapLength, flags = { training: true } }) {
  await R.init();
  const owner = createWorldOwner(R, { x: 0, y: -PHYSICS.gravity, z: 0 }, { timeStepSeconds: PHYSICS.timeStepSeconds });
  const { world } = owner;
  try {
    const spawn = addSpa(world, scene);
    if (!lamps) removeLamps(world, spawn);
    const session = createDrivingPhysics(world, LAP_RUN.car, spawn, { ...flags });
    const drive = createPurePursuit({ pointAt }, { wheelbaseM: session.car.spec.wheelbase, config: LAP_BOT });
    const progress = createLapProgress(loadCentreline());
    const dt = PHYSICS.timeStepSeconds;
    const failures = [];
    const impacts = {};
    let startS = 0;
    let time = 0;
    let s = 0;
    let checkpoint = { time: 0, sMax: 0 };
    let lastImpact = null;

    for (;;) {
      const state = carState(session.car.body);
      session.step(drive({ ...state, s }, targetSpeed));
      time += dt;
      if (session.impact) {
        lastImpact = session.impact.type;
        impacts[lastImpact] = (impacts[lastImpact] ?? 0) + 1;
      }
      const after = carState(session.car.body);
      const result = progress.update({ ...after, dt });
      s = result.s;
      if (startS + result.sMax >= distanceM) return { finished: true, timeS: time, failures, impacts };

      let cause = causeOf(session, result, lastImpact);
      if (!cause && time - checkpoint.time >= LAP_RUN.stallWindowS) {
        if (result.sMax - checkpoint.sMax < LAP_RUN.stallProgressM) cause = 'stalled';
        checkpoint = { time, sMax: result.sMax };
      }
      if (!cause) continue;

      failures.push({ cause, s: startS + result.sMax, x: after.x, z: after.z, speed: after.speed, timeS: time });
      startS += result.sMax + LAP_RUN.respawnAheadM;
      if (startS >= distanceM) return { finished: false, timeS: time, failures, impacts };
      const pose = pointAt(startS);
      session.reset(false, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.headingRad });
      progress.reset(startS);
      s = startS;
      checkpoint = { time, sMax: 0 };
      lastImpact = null;
    }
  } finally {
    owner.dispose();
  }
}
