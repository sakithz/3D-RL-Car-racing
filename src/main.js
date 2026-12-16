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
import { PLAYLIST } from './music/playlist.js';
import { createAudioSystem } from './audio/audioSystem.js';

import trackUrl from '../assets/processed/track.glb?url';
import collisionUrl from '../assets/processed/track-collision.glb?url';
import measurements from '../assets/processed/track-measurements.json';

async function start() {
  const params = new URLSearchParams(location.search);
  const raw = params.has('raw');
  const overview = raw || params.has('overview') || params.has('debug');
  if (params.has('collisiontest')) return startCollisionTestPage();
  createLocalPlayer(document.getElementById('player'), PLAYLIST);
  const id = params.get('car') === 'g63' ? 'g63' : 'porsche';

  const viewer = createTrackViewer(document.getElementById('viewer'), { orbit: overview });
  const status = document.getElementById('status');
  // Start these now so they download alongside the track instead of after it.
  const carLoad = overview ? null : loadCarScene(id);
  const collisionLoad = overview || params.has('plane') ? null : loadTrackModel(collisionUrl);
  carLoad?.catch(() => {});
  collisionLoad?.catch(() => {});
  let track;
  if (overview || !params.has('plane')) {
    try {
      track = await loadTrackModel(raw ? '/' + ASSET_PATHS.rawTrack : trackUrl);
    } catch (error) {
      if (overview) throw error;
      console.warn('Spa unavailable. Using the flat test plane.', error);
    }
  }

  if (track) {
    if (!raw) prepareScenery(track);
    viewer.scene.add(track);
    logTrackFacts(track, measurements, raw ? TRACK.metresPerSourceUnit : 1);
    const debugView = createDebugSurfaceView(track);
    bindDebugToggle(document.getElementById('debug-toggle'), (enabled) => debugView.setEnabled(enabled), {
      key: 'v',
      queryParam: 'debug',
    });
  } else {
    document.getElementById('debug-panel').hidden = true;
  }

  if (overview) {
    viewer.frame(track);
    document.getElementById('views').hidden = false;
    status.hidden = true;
    return;
  }

  track?.traverse((node) => {
    if (node.isMesh) node.receiveShadow = true;
  });
  status.textContent = 'Loading car…';
  const collision = track ? await collisionLoad : null;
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

  await startDrivingSession(viewer, { collision, carId: id, audio: createAudioSystem(), carScene: carLoad });
  document.getElementById("controls-hint").hidden = false;
  document.getElementById('views').hidden = false;
  status.hidden = true;
}

start().catch((error) => {
  console.error(error);
  document.getElementById('status').textContent = `Could not load the viewer: ${error.message}`;
});
