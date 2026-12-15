import { ASSET_PATHS } from './config.js';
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

  // Step 3 shows the raw model. Step 4 switches this to the processed track.
  const [track, measurements] = await Promise.all([
    loadTrackModel(assetUrl(ASSET_PATHS.rawTrack)),
    fetchMeasurements(),
  ]);
  viewer.scene.add(track);
  viewer.frame(track);
  logTrackFacts(track, measurements);

  const debugView = createDebugSurfaceView(track);
  bindDebugToggle(document.getElementById('debug-toggle'), (enabled) => debugView.setEnabled(enabled));
  status.hidden = true;
}

start().catch((error) => {
  console.error(error);
  document.getElementById('status').textContent = `Could not load the track: ${error.message}`;
});
