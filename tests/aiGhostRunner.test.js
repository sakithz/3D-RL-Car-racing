import assert from 'node:assert/strict';
import test from 'node:test';
import { createGhostRunner } from '../src/ai/ghostRunner.js';
import { createContractEnv } from '../src/rl/contractEnv.js';
import { parseEpisode } from '../src/debug/episodeReplay.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const DECISIONS = 40;
const START = { startS: 1200, lateralOffset: 0, headingOffset: 0, speed: 20 };
const ACTION = [0, 0.4];
const DECISION_TICKS = 4;
const POSITION_TOLERANCE_M = 1e-6;
const DISTANCE_TOLERANCE_M = 1; // straight road: the chord and the arc agree to within a metre

test('a ghost covers the same ground as the contract environment does with the same actions', async () => {
  const scene = await loadCollisionScene();
  const episode = parseEpisode({ version: 1, car: 'porsche', decisionTicks: DECISION_TICKS, startOptions: START,
    actions: Array.from({ length: DECISIONS + 1 }, () => ACTION) });
  const ghost = await createGhostRunner({ scene, episode });
  const reference = await createContractEnv({ scene, car: 'porsche' });
  try {
    ghost.reset();
    reference.reset(START);
    let sMax = 0;
    for (let i = 0; i < DECISIONS; i++) sMax = reference.step(ACTION).info.sMax;
    for (let tick = 0; tick < DECISIONS * DECISION_TICKS; tick++) assert.equal(ghost.advanceTick(), true);
    assert.equal(ghost.decisions, DECISIONS);
    const pose = ghost.pose();
    assert.ok(sMax > 50, `the reference covered ${sMax} m`);
    const start = ghost.reset();
    const moved = Math.hypot(pose.x - start.x, pose.z - start.z);
    assert.ok(Math.abs(moved - sMax) < DISTANCE_TOLERANCE_M, `the ghost moved ${moved} m, the reference ${sMax} m`);
    assert.equal(ghost.finished, false);
  } finally {
    ghost.dispose();
    reference.dispose();
  }
});

test('a ghost blends between decisions, stops at the end of its recording, and starts over on reset', async () => {
  const scene = await loadCollisionScene();
  const episode = parseEpisode({ version: 1, car: 'porsche', decisionTicks: DECISION_TICKS, startOptions: START,
    actions: [ACTION, ACTION] });
  const ghost = await createGhostRunner({ scene, episode });
  try {
    const start = ghost.reset();
    ghost.advanceTick();
    const early = ghost.pose();
    ghost.advanceTick();
    ghost.advanceTick();
    ghost.advanceTick();
    const decided = ghost.pose();
    const travelled = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    assert.ok(travelled(start, early) > POSITION_TOLERANCE_M && travelled(start, early) < travelled(start, decided));
    for (let tick = 0; tick < DECISION_TICKS; tick++) ghost.advanceTick();
    assert.equal(ghost.finished, true);
    assert.equal(ghost.advanceTick(), false);
    assert.deepEqual(ghost.reset(), start);
    assert.equal(ghost.finished, false);
  } finally {
    ghost.dispose();
  }
});
