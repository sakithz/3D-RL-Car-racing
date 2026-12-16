import { prepareScenery } from './track/scenery.js';
import { ASSET_PATHS, TRACK } from './config.js';
import { startDrivingSession } from './car/drivingSession.js';
import { loadCarScene } from './car/model.js';
import { createColliderDebugView } from './track/colliderDebugView.js';
import { createDebugSurfaceView } from './track/debugSurfaceView.js';
import { logTrackFacts } from './track/describeLoadedTrack.js';
import { loadTrackModel } from './track/loadTrackModel.js';
import { bindDebugToggle } from './ui/debugToggle.js';
import { startCollisionTestPage } from './ui/collisionTestPage.js';
import { createTrackViewer } from './ui/trackViewer.js';
import { createLocalPlayer } from './ui/localPlayer.js';
import { createLoadingScreen } from './ui/loadingScreen.js';
import { PLAYLIST } from './music/playlist.js';
import { createAudioSystem } from './audio/audioSystem.js';

import trackUrl from '../assets/processed/track.glb?url';
import collisionUrl from '../assets/processed/track-collision.glb?url';
import measurements from '../assets/processed/track-measurements.json';

function nextPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

async function start() {
  const params = new URLSearchParams(location.search);
  const raw = params.has('raw');
  const debugMode = params.has('debug');
  const overview = raw || params.has('overview');
  if (params.has('collisiontest')) {
    document.getElementById('loading-screen')?.remove();
    return startCollisionTestPage();
  }
  const loading = createLoadingScreen();
  const loadsTrack = overview || debugMode || !params.has('plane');
  loading?.setProgress(0.06, loadsTrack ? 'Loading track…' : 'Loading vehicle…');
  createLocalPlayer(document.getElementById('player'), PLAYLIST);
  const id = params.get('car') === 'g63' ? 'g63' : 'porsche';

  const viewer = createTrackViewer(document.getElementById('viewer'), { orbit: overview || debugMode });
  const status = document.getElementById('status');
  // Start these now so they download alongside the track instead of after it.
  const carLoad = overview ? null : loadCarScene(id);
  const collisionLoad = overview || (params.has('plane') && !debugMode) ? null : loadTrackModel(collisionUrl);
  carLoad?.catch(() => {});
  collisionLoad?.catch(() => {});
  let track;
  if (loadsTrack) {
    try {
      track = await loadTrackModel(raw ? '/' + ASSET_PATHS.rawTrack : trackUrl);
      loading?.setProgress(0.38, 'Preparing scenery…');
    } catch (error) {
      if (overview || debugMode) throw error;
      console.warn('Spa unavailable. Using the flat test plane.', error);
    }
  }

  if (track) {
    if (!raw) prepareScenery(track);
    viewer.scene.add(track);
    logTrackFacts(track, measurements, raw ? TRACK.metresPerSourceUnit : 1);
    const debugView = createDebugSurfaceView(track);
    if (!debugMode) {
      bindDebugToggle(document.getElementById('debug-toggle'), (enabled) => debugView.setEnabled(enabled), {
        key: 'v',
        queryParam: 'debug',
      });
    }
  } else {
    document.getElementById('debug-panel').hidden = true;
  }

  if (debugMode) {
    document.getElementById('debug-panel').hidden = true;
    loading?.setProgress(0.52, 'Loading collision…');
    const collision = await collisionLoad;
    loading?.setProgress(0.64, 'Loading vehicle…');
    const carScene = await carLoad;
    const { startDebugSession } = await import('./debug/debugSession.js');
    await startDebugSession(viewer, { collision, carScene, carId: id });
    loading?.setProgress(0.95, 'Starting debug viewer…');
    await nextPaint();
    await loading?.finish();
    document.getElementById('debug-panel').hidden = true;
    document.getElementById('views').hidden = true;
    status.hidden = true;
    return;
  }

  if (overview) {
    viewer.frame(track);
    loading?.setProgress(0.9, 'Framing the circuit…');
    await nextPaint();
    await loading?.finish();
    document.getElementById('views').hidden = false;
    status.hidden = true;
    return;
  }

  track?.traverse((node) => {
    if (node.isMesh) node.receiveShadow = true;
  });
  const hasCollision = Boolean(track) && !params.has('plane');
  loading?.setProgress(0.52, hasCollision ? 'Loading collision…' : 'Preparing session…');
  const collision = hasCollision ? await collisionLoad : null;
  if (collision) {
    const colliderView = createColliderDebugView(collision);
    viewer.scene.add(colliderView.object);
    bindDebugToggle(document.getElementById('collider-toggle'), (enabled) => colliderView.setEnabled(enabled), {
      key: 'c',
      queryParam: 'colliders',
    });
  } else {
    document.getElementById('collider-toggle').closest('label').hidden = true;
  }

  loading?.setProgress(0.64, 'Loading vehicle…');
  const carScene = carLoad ? await carLoad : null;
  loading?.setProgress(0.8, 'Preparing vehicle…');
  const session = await startDrivingSession(viewer, {
    collision,
    carId: id,
    audio: createAudioSystem(),
    carScene,
  });
  loading?.setProgress(0.95, 'Starting lights…');
  await nextPaint();
  await loading?.finish();
  session.begin();
  document.getElementById("controls-hint").hidden = false;
  document.getElementById('views').hidden = false;
  status.hidden = true;
}

start().catch((error) => {
  console.error(error);
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen) loadingScreen.hidden = true;
  const status = document.getElementById('status');
  status.hidden = false;
  status.textContent = `Could not load the viewer: ${error.message}`;
});
