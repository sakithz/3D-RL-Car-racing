/**
 * RL debug viewer session: runs the headless training environment in the
 * browser, applies the contract action mapper, and feeds the overlay, side
 * panel and optional episode replay.
 */
import { Group } from 'three';
import measurements from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { PHYSICS } from '../config.js';
import { createDrivingInput } from '../input/drivingInput.js';
import { tuning } from '../physics/vehicle.js';
import { RESET_DEFAULTS } from '../rl/defaults.js';
import { ACTION_MAPPER_CONFIG, createActionMapper } from '../rl/actionMapper.js';
import { createEnv } from '../rl/env.js';
import { OBSERVATION_CONFIG, createObsBuilder } from '../rl/obsBuilder.js';
import { createReward } from '../rl/reward.js';
import { createTermination } from '../rl/termination.js';
import { curvatureAt, halfWidthsAt, loadCentreline, pointAt } from '../track/centreline.js';
import { createLapProgress } from '../track/lapProgress.js';
import { DEBUG_PANEL_CONFIG, createDebugPanel } from './debugPanel.js';
import { EPISODE_FORMAT, createEpisodeRecorder, parseEpisode, serializeEpisode } from './episodeReplay.js';
import { buildDebugSnapshot } from './debugSnapshot.js';
import { DEBUG_OVERLAY_CONFIG } from './overlayGeometry.js';
import { createDebugOverlayView } from './overlayView.js';
import './debug.css';

/** Settings for the debug viewer session. */
export const DEBUG_SESSION_CONFIG = Object.freeze({
  /** Physics ticks held per decision (docs/rl-contract.md). */
  decisionTicks: EPISODE_FORMAT.decisionTicks,
  /** Most decisions simulated in one render frame, so a stalled frame catches up evenly. */
  maxDecisionsPerFrame: 4,
  /** Start options for a live episode. */
  startOptions: Object.freeze({
    startS: RESET_DEFAULTS.startS,
    lateralOffset: RESET_DEFAULTS.lateralOffset,
    headingOffset: RESET_DEFAULTS.headingOffset,
    speed: RESET_DEFAULTS.speed,
  }),
  /** Action shown before the first decision. */
  initialAction: Object.freeze([0, 0]),
  /** Timestep used for the initial projection of the car onto the centreline, s. */
  initialProgressDtS: 0,
  /** Download name for a saved episode. */
  saveFilename: DEBUG_PANEL_CONFIG.saveFilename,
  /** Number of values in a throttle/brake pair. */
  pedalCount: 1,
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function pickStartOptions(source = {}) {
  return Object.fromEntries(EPISODE_FORMAT.startOptionKeys.map((key) => [
    key,
    Number.isFinite(source[key]) ? source[key] : DEBUG_SESSION_CONFIG.startOptions[key],
  ]));
}

/** Turns a keyboard/gamepad input snapshot into a contract [steer, throttleBrake] action. */
export function inputToAction(controls = {}) {
  const steer = Number.isFinite(controls.steer) ? controls.steer : 0;
  const throttle = Number.isFinite(controls.throttle) ? Math.max(0, controls.throttle) : 0;
  const brake = Number.isFinite(controls.brake) ? Math.max(0, controls.brake) : 0;
  const throttleBrake = clamp(throttle - brake, ACTION_MAPPER_CONFIG.throttleBrakeMin, ACTION_MAPPER_CONFIG.throttleBrakeMax);
  return [
    clamp(steer, ACTION_MAPPER_CONFIG.steerMin, ACTION_MAPPER_CONFIG.steerMax),
    throttleBrake,
  ];
}

function progressSample(state, dt) {
  return {
    x: state.position.x,
    z: state.position.z,
    headingRad: state.yaw,
    speed: state.localVelocity.forward,
    dt,
  };
}

/**
 * @param {object} viewer from createTrackViewer
 * @param {object} assets
 * @param {object} assets.collision loaded track-collision scene
 * @param {object} [assets.carScene] loaded car scene (from loadCarScene)
 * @param {'porsche' | 'g63'} [assets.carId]
 */
export async function startDebugSession(viewer, { collision, carScene = null, carId = EPISODE_FORMAT.defaultCar } = {}) {
  if (!collision) throw new Error('The debug viewer needs the collision scene');
  const centreline = loadCentreline();
  const decisionTicks = DEBUG_SESSION_CONFIG.decisionTicks;
  const decisionSeconds = decisionTicks * PHYSICS.timeStepSeconds;

  const env = await createEnv({ scene: collision, car: carId });
  const lapProgress = createLapProgress(centreline);
  const obsBuilder = createObsBuilder({ curvatureAt, halfWidthsAt }, OBSERVATION_CONFIG);
  const reward = createReward();
  const termination = createTermination({ track: { halfWidthsAt } });
  const mapper = createActionMapper();
  const input = createDrivingInput();

  const carRoot = new Group();
  carRoot.name = 'rl-debug-car';
  if (carScene) {
    const spec = measurements[carId];
    const com = tuning[carId].com;
    if (spec) {
      carScene.scale.setScalar(spec.scale);
      carScene.rotation.x = spec.rotateX;
      carScene.position.fromArray(spec.origin).multiplyScalar(-spec.scale);
      carScene.position.y -= com;
    } else {
      carScene.position.y -= com;
    }
    carRoot.add(carScene);
  }
  viewer.scene.add(carRoot);

  const overlay = createDebugOverlayView(
    viewer.scene,
    { centreline, pointAt, halfWidthsAt },
    DEBUG_OVERLAY_CONFIG,
  );

  let mode = 'live';
  let paused = false;
  let replay = null;
  let replayFilename = '';
  let replayIndex = 0;
  let recorder = null;
  let state = null;
  let progressInfo = null;
  let prevRewardInfo = { sMax: 0, laps: 0, action: [...DEBUG_SESSION_CONFIG.initialAction] };
  let decisionIndex = 0;
  let totalReward = 0;
  let terminated = false;
  let terminationReason = null;
  let latestInput = { steer: 0, throttle: 0, brake: 0, reset: false };
  let accumulator = 0;
  let panel = null;

  function syncCar() {
    carRoot.position.set(state.position.x, state.position.y, state.position.z);
    carRoot.rotation.set(0, state.yaw, 0);
    viewer.focusCar(carRoot);
  }

  function refreshPanel({ observation, action, rewardValue }) {
    const snapshot = buildDebugSnapshot({
      observation,
      lastAction: action,
      reward: rewardValue,
      totalReward,
      terminationReason,
      progressInfo,
      decisionIndex,
    });
    panel?.update(snapshot);
  }

  function updateReplayStatus() {
    if (mode !== 'replay' || !replay) return;
    const suffix = replay.car !== carId ? ` · recorded with ${replay.car}, running ${carId}` : '';
    if (terminationReason) {
      panel?.setStatus(`${DEBUG_PANEL_CONFIG.replayDone}: ${terminationReason}${suffix}`);
    } else {
      panel?.setStatus(
        `${DEBUG_PANEL_CONFIG.replayLabel}: ${replayFilename} (${decisionIndex}/${replay.actions.length} decisions)${suffix}`,
      );
    }
  }

  function resetEpisode(startOptions) {
    const options = pickStartOptions(startOptions);
    state = env.reset(options);
    lapProgress.reset(options.startS);
    progressInfo = lapProgress.update(progressSample(state, DEBUG_SESSION_CONFIG.initialProgressDtS));
    termination.reset();
    mapper.reset();
    prevRewardInfo = { sMax: 0, laps: 0, action: [...DEBUG_SESSION_CONFIG.initialAction] };
    decisionIndex = 0;
    totalReward = 0;
    terminated = false;
    terminationReason = null;
    accumulator = 0;
    overlay.update(state, progressInfo);
    syncCar();
    const observation = obsBuilder.build(state, progressInfo, DEBUG_SESSION_CONFIG.initialAction);
    refreshPanel({ observation, action: DEBUG_SESSION_CONFIG.initialAction, rewardValue: 0 });
  }

  function startLive() {
    mode = 'live';
    replay = null;
    replayIndex = 0;
    paused = false;
    panel?.setPaused(false);
    const options = pickStartOptions(DEBUG_SESSION_CONFIG.startOptions);
    recorder = createEpisodeRecorder({ startOptions: options, car: carId, decisionTicks });
    resetEpisode(options);
    panel?.setSaveEnabled(false);
    panel?.setStatus(`${DEBUG_PANEL_CONFIG.liveLabel} · recording`);
  }

  function startReplay(episode, filename) {
    mode = 'replay';
    replay = episode;
    replayFilename = filename;
    replayIndex = 0;
    paused = false;
    panel?.setPaused(false);
    resetEpisode(episode.startOptions);
    panel?.setSaveEnabled(true);
    updateReplayStatus();
  }

  function stepDecision() {
    if (terminated) return false;
    let action;
    if (mode === 'replay') {
      if (replayIndex >= replay.actions.length) {
        panel?.setStatus(DEBUG_PANEL_CONFIG.replayDone);
        terminated = true;
        return false;
      }
      action = replay.actions[replayIndex];
      replayIndex += 1;
    } else {
      action = inputToAction(latestInput);
      recorder?.record(action);
      panel?.setSaveEnabled(Boolean(recorder && recorder.decisionCount > 0));
    }

    const controls = mapper.map(action, { forwardSpeedMps: state.localVelocity.forward });
    const run = env.stepMany(controls, decisionTicks);
    state = run.state;
    const dt = run.ticks * PHYSICS.timeStepSeconds;
    progressInfo = lapProgress.update(progressSample(state, dt));
    const contractReason = termination.update(state, progressInfo, dt);
    terminationReason = contractReason ?? (run.terminated || run.truncated ? state.reason : null);
    const rewardInfo = {
      sMax: progressInfo.sMax,
      laps: progressInfo.laps,
      progress: progressInfo.progressDelta,
      action: [...action],
    };
    const rewardValue = reward.compute(prevRewardInfo, rewardInfo, action, terminationReason);
    totalReward += rewardValue;
    prevRewardInfo = { ...rewardInfo };
    decisionIndex += 1;
    const observation = obsBuilder.build(state, progressInfo, action);

    overlay.update(state, progressInfo);
    syncCar();
    refreshPanel({ observation, action, rewardValue });

    if (terminationReason) {
      terminated = true;
      if (mode === 'replay') {
        updateReplayStatus();
      } else {
        panel?.setStatus(`${DEBUG_PANEL_CONFIG.liveDone}: ${terminationReason}`);
      }
      return false;
    }
    if (mode === 'replay') {
      updateReplayStatus();
      if (replayIndex >= replay.actions.length) {
        terminated = true;
        panel?.setStatus(DEBUG_PANEL_CONFIG.replayDone);
        return false;
      }
    }
    return true;
  }

  function downloadEpisode() {
    const episode = mode === 'replay' && replay ? replay : recorder.toJSON();
    const json = serializeEpisode(episode);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = DEBUG_SESSION_CONFIG.saveFilename;
    link.click();
    URL.revokeObjectURL(url);
  }

  const panelHandlers = {
    onTogglePause() {
      paused = !paused;
      panel?.setPaused(paused);
    },
    onReset: () => startLive(),
    onRecordNew: () => startLive(),
    onSave: () => downloadEpisode(),
    onLoadReplayText(text, filename) {
      const episode = parseEpisode(text);
      startReplay(episode, filename);
    },
    onError(message) {
      panel?.setStatus(`Replay load failed: ${message}`);
    },
  };
  panel = createDebugPanel(document.body, panelHandlers);
  startLive();

  viewer.setFrameCallback((dt) => {
    latestInput = input.poll();
    if (mode === 'live' && latestInput.reset) {
      startLive();
      return;
    }
    if (paused) return;
    accumulator += dt;
    let steps = 0;
    while (accumulator >= decisionSeconds && steps < DEBUG_SESSION_CONFIG.maxDecisionsPerFrame) {
      accumulator -= decisionSeconds;
      steps += 1;
      if (!stepDecision()) break;
    }
    if (steps === DEBUG_SESSION_CONFIG.maxDecisionsPerFrame) accumulator %= decisionSeconds;
  });

  return {
    env,
    panel,
    overlay,
    get mode() {
      return mode;
    },
  };
}
