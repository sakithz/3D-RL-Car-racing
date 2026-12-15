import { ASSET_PATHS, TRACK } from './config.js';
import { createDebugSurfaceView } from './track/debugSurfaceView.js';
import { logTrackFacts } from './track/describeLoadedTrack.js';
import { loadTrackModel } from './track/loadTrackModel.js';
import { bindDebugToggle } from './ui/debugToggle.js';
import { createTrackViewer } from './ui/trackViewer.js';

import trackUrl from '../assets/processed/track.glb?url';
import collisionUrl from '../assets/processed/track-collision.glb?url';
import measurements from '../assets/processed/track-measurements.json';

async function start() {
  const viewer = createTrackViewer(document.getElementById('viewer'));
  const status = document.getElementById('status');

  const params = new URLSearchParams(location.search);
  const raw = params.has('raw');
  const overview = raw || params.has('overview') || params.has('debug');
  const id = params.get('car') === 'g63' ? 'g63' : 'r34';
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
    viewer.scene.add(track);
    logTrackFacts(track, measurements, raw ? TRACK.metresPerSourceUnit : 1);
    const debugView = createDebugSurfaceView(track);
    bindDebugToggle(document.getElementById('debug-toggle'), (enabled) => debugView.setEnabled(enabled));
  } else {
    document.getElementById('debug-panel').hidden = true;
  }
  if (overview) {
    viewer.frame(track);
  } else {
    status.textContent = 'Loading car…';
    const { previewCar } = await import('./car/preview.js');
    const collision = track ? await loadTrackModel(collisionUrl) : null;
    await previewCar(viewer, collision, id);
  }
  document.getElementById('views').hidden = false;
  status.hidden = true;
}

start().catch((error) => {
  console.error(error);
  document.getElementById('status').textContent = `Could not load the viewer: ${error.message}`;
});
