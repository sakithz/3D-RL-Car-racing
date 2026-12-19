/**
 * Diagnostic for corner cutting: records per-decision progress against the distance the car
 * actually travelled and surfaces it touched. Runs either the pure-pursuit lap bot or a saved
 * replay's actions through the same physics/contract rules as createContractEnv.
 *
 *   node tools/checkShortcuts.js lapbot [--speed 16]
 *   node tools/checkShortcuts.js replay <episode.json> [--segment-end 2121]
 */
import { readFile } from 'node:fs/promises';
import { createEnv } from '../src/rl/env.js';
import { createActionMapper } from '../src/rl/actionMapper.js';
import { CONTRACT_ENV_CONFIG } from '../src/rl/contractEnv.js';
import { TERMINATION_CONFIG, createTermination, isTerminatedReason } from '../src/rl/termination.js';
import { SEGMENT_DONE_REASON } from '../src/rl/trainingSegment.js';
import { halfWidthsAt, loadCentreline, pointAt } from '../src/track/centreline.js';
import { createLapProgress } from '../src/track/lapProgress.js';
import { loadCollisionScene } from '../tests/helpers/loadCollisionScene.js';
import { createPurePursuit, LAP_BOT } from './lib/purePursuit.js';
import cars from '../assets/processed/car-measurements.json' with { type: 'json' };
import { parseEpisode } from '../src/debug/episodeReplay.js';

const args = process.argv.slice(2);
const mode = args[0];
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
};
const speed = Number(flag('speed', 16));
const segmentEndS = flag('segment-end', null) === null ? null : Number(flag('segment-end', null));
const replayPath = mode === 'replay' ? args[1] : null;
if (!['lapbot', 'replay'].includes(mode) || (mode === 'replay' && !replayPath)) {
  throw new Error('usage: node tools/checkShortcuts.js lapbot [--speed N] | replay <episode.json> [--segment-end S]');
}

const episode = mode === 'replay' ? parseEpisode(await readFile(replayPath, 'utf8')) : null;
const start = mode === 'replay'
  ? episode.startOptions
  : { startS: 0, lateralOffset: 0, headingOffset: 0, speed: 0 };
const timeLimitS = mode === 'replay' ? 120 : 600;
const noProgressWindowS = mode === 'replay' ? 5 : 60;
const noProgressMetres = mode === 'replay' ? 1 : 5;
const car = episode?.car ?? 'porsche';

const scene = await loadCollisionScene();
const env = await createEnv({ scene, car, seed: 42, timeLimitS, noProgressWindowS, noProgressMetres, profile: 'training', progress: 'lap' });
const lapProgress = createLapProgress(loadCentreline());
const termination = createTermination({
  track: { halfWidthsAt },
  config: { ...TERMINATION_CONFIG, timeLimitS, noProgressWindowS, noProgressMetres, tickSeconds: env.timeStepSeconds },
});
const mapper = createActionMapper();
const pursuit = createPurePursuit({ pointAt }, { wheelbaseM: cars[car].wheelbase, config: LAP_BOT });
const dt = env.timeStepSeconds;
const decisionTicks = CONTRACT_ENV_CONFIG.decisionTicks;
const decSec = decisionTicks * dt;

let state = env.reset(start);
lapProgress.reset(start.startS);
const projected = lapProgress.update({ x: state.position.x, z: state.position.z, headingRad: state.yaw,
  speed: state.localVelocity.forward, dt: 0 });
termination.reset();
mapper.reset();
const baseSMax = projected.sMax;
let s = projected.s;
let decision = 0;
let simTime = 0;
const rows = [];
let reason = null;
const lapLength = loadCentreline().lapLength;

while (decision < 20000) {
  if (mode === 'replay' && decision >= episode.actions.length) break;
  let action;
  let controls;
  if (mode === 'replay') {
    if (decision >= episode.actions.length) break;
    action = episode.actions[decision];
    controls = mapper.map(action, { forwardSpeedMps: state.localVelocity.forward });
  } else {
    const c = pursuit({ ...state.position, headingRad: state.yaw, speed: state.localVelocity.forward, s }, speed);
    controls = c;
    action = [c.steering, c.throttle - c.brake];
  }
  const startPos = state.position;
  let pathM = 0;
  let wallHit = false;
  let ticks = 0;
  while (ticks < decisionTicks) {
    const before = env.state().position;
    state = env.step(controls);
    ticks += 1;
    pathM += Math.hypot(state.position.x - before.x, state.position.z - before.z);
    wallHit ||= state.wallHit;
    if (state.terminated || state.truncated) break;
  }
  if (wallHit && !state.wallHit) state = { ...state, wallHit };
  const stepDt = ticks * dt;
  simTime += stepDt;
  const info = lapProgress.update({ x: state.position.x, z: state.position.z, headingRad: state.yaw,
    speed: state.localVelocity.forward, dt: stepDt });
  s = info.s;
  const contractReason = termination.update(state, info, stepDt);
  const sMax = info.sMax - baseSMax;
  const finishedSegment = segmentEndS !== null && start.startS + sMax >= segmentEndS;
  reason = contractReason ?? (state.terminated || state.truncated ? state.reason : null)
    ?? (finishedSegment ? SEGMENT_DONE_REASON : null);
  const widths = halfWidthsAt(s);
  const edge = info.lateralOffset >= 0 ? widths.left : widths.right;
  rows.push({
    decision: decision + 1,
    simTime,
    s,
    sMax,
    progressDelta: info.progressDelta,
    pathM,
    ratio: pathM > 0 ? info.progressDelta / pathM : null,
    speed: state.localVelocity.forward,
    x: state.position.x,
    z: state.position.z,
    lateralOffset: info.lateralOffset,
    edge,
    overEdge: Math.abs(info.lateralOffset) - edge,
    headingError: info.headingError,
    surfaces: [...state.surfaces],
    wallHit,
    action: [...action],
    reason,
  });
  decision += 1;
  if (reason) break;
  if (mode === 'lapbot' && sMax >= lapLength) {
    reason = 'lap-complete';
    break;
  }
}

env.dispose();

const moving = rows.filter((r) => r.pathM > 0.05 && r.speed > 1);
const jumps = moving
  .map((r) => ({ ...r, excess: r.progressDelta - r.pathM, excessRatio: r.progressDelta / r.pathM }))
  .filter((r) => r.excess > Math.max(0.25, 0.25 * r.pathM) || r.progressDelta > 4.9)
  .sort((a, b) => b.excess - a.excess);
const offRoad = rows.filter((r) => r.surfaces.some((surface) => !['asphalt', 'kerb'].includes(surface)));
const offAsphalt = rows.filter((r) => r.surfaces.some((surface) => surface !== 'asphalt'));
function intervals(list) {
  const out = [];
  let current = null;
  for (const row of list) {
    if (!current || row.decision > current.last.decision + 1) {
      current = { first: row, last: row, count: 1, maxOverEdge: row.overEdge, maxProgress: row.progressDelta, maxRatio: row.ratio ?? 0 };
      out.push(current);
    } else {
      current.last = row;
      current.count += 1;
      current.maxOverEdge = Math.max(current.maxOverEdge, row.overEdge);
      current.maxProgress = Math.max(current.maxProgress, row.progressDelta);
      current.maxRatio = Math.max(current.maxRatio, row.ratio ?? 0);
    }
  }
  return out;
}
const summary = {
  mode,
  speed: mode === 'lapbot' ? speed : undefined,
  finishReason: reason,
  decisions: rows.length,
  simTimeS: Number(simTime.toFixed(3)),
  sMax: Number(rows.at(-1)?.sMax.toFixed(3) ?? 0),
  finalS: Number(rows.at(-1)?.s.toFixed(3) ?? s.toFixed(3)),
  maxProgressDelta: Number(Math.max(...rows.map((r) => r.progressDelta)).toFixed(3)),
  maxSpeed: Number(Math.max(...rows.map((r) => Math.abs(r.speed))).toFixed(2)),
  offRoadDecisions: offRoad.length,
  offRoadIntervals: intervals(offRoad).map((it) => ({
    fromDecision: it.first.decision, toDecision: it.last.decision, count: it.count,
    fromS: Number(it.first.s.toFixed(1)), toS: Number(it.last.s.toFixed(1)),
    fromXZ: [Number(it.first.x.toFixed(1)), Number(it.first.z.toFixed(1))],
    toXZ: [Number(it.last.x.toFixed(1)), Number(it.last.z.toFixed(1))],
    firstSurfaces: it.first.surfaces,
    maxOverEdgeM: Number(it.maxOverEdge.toFixed(2)), maxProgressDeltaM: Number(it.maxProgress.toFixed(2)),
    maxRatio: Number(it.maxRatio.toFixed(2)),
  })),
  offAsphaltDecisions: offAsphalt.length,
  jumpCandidates: jumps.slice(0, 20).map((r) => ({
    decision: r.decision, s: Number(r.s.toFixed(2)), sMax: Number(r.sMax.toFixed(2)),
    progressDelta: Number(r.progressDelta.toFixed(3)), pathM: Number(r.pathM.toFixed(3)),
    excess: Number(r.excess.toFixed(3)), ratio: Number(r.excessRatio.toFixed(2)),
    speed: Number(r.speed.toFixed(2)), lateralOffset: Number(r.lateralOffset.toFixed(2)),
    edge: Number(r.edge.toFixed(2)), surfaces: r.surfaces, reason: r.reason,
  })),
};
console.log(JSON.stringify(summary, null, 2));
