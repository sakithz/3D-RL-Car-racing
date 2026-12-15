import { ASSET_PATHS, TRACK } from './config.js';
import { createDebugSurfaceView } from './track/debugSurfaceView.js';
import { logTrackFacts } from './track/describeLoadedTrack.js';
import { loadTrackModel } from './track/loadTrackModel.js';
import { bindDebugToggle } from './ui/debugToggle.js';
import { createTrackViewer } from './ui/trackViewer.js';

/** Paths in ASSET_PATHS are project-relative; the dev server serves the project root. */
const assetUrl = (relativePath) => `/${relativePath}`;

async function fetchMeasurements() {
  const response = await fetch(assetUrl(ASSET_PATHS.measurements));
  return response.ok ? response.json() : null;
}

async function start() {
  const viewer = createTrackViewer(document.getElementById('viewer'));
  const status = document.getElementById('status');

  const params = new URLSearchParams(location.search);
  const overview = params.has('overview') || params.has('debug');
  const id = params.get('car') === 'g63' ? 'g63' : 'r34';
  let track;
  if (overview || !params.has('plane')) {
    try {
      track = await loadTrackModel(assetUrl(ASSET_PATHS.rawTrack));
    } catch (error) {
      if (overview) throw error;
      console.warn('Spa unavailable. Using the flat test plane.', error);
    }
  }
  if (track) {
    viewer.scene.add(track);
    logTrackFacts(track, await fetchMeasurements());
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
    await previewCar(viewer, track, id);
  }
  document.getElementById('views').hidden = false;
  // The processed track is in metres. "?raw" loads the untouched source model instead, for comparison.
  const showRaw = new URLSearchParams(window.location.search).has('raw');
  const trackPath = showRaw ? ASSET_PATHS.rawTrack : ASSET_PATHS.processedTrack;
  const [track, measurements] = await Promise.all([loadTrackModel(assetUrl(trackPath)), fetchMeasurements()]);
  viewer.scene.add(track);
  viewer.frame(track);
  logTrackFacts(track, measurements, showRaw ? TRACK.metresPerSourceUnit : 1);

  const debugView = createDebugSurfaceView(track);
  bindDebugToggle(document.getElementById('debug-toggle'), (enabled) => debugView.setEnabled(enabled));
  status.hidden = true;
}

start().catch((error) => {
  console.error(error);
  document.getElementById('status').textContent = `Could not load the viewer: ${error.message}`;
});
