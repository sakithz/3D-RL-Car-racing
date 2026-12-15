import R from '@dimforge/rapier3d-compat';
import collisionUrl from '../../assets/processed/track-collision.glb?url';
import { createColliderDebugView } from '../track/colliderDebugView.js';
import { loadTrackModel } from '../track/loadTrackModel.js';
import { formatTable } from '../physics/collisionTest/formatResults.js';
import { runCollisionTests } from '../physics/collisionTest/runCollisionTests.js';
import { bindDebugToggle } from './debugToggle.js';
import { renderResultsTable } from './collisionTestResults.js';
import { createResultMarkers } from './collisionTestMarkers.js';
import { createTrackViewer } from './trackViewer.js';
import './collisionTest.css';

const DROP_COLUMNS = ['point', 'group', 'shape', 'reason', 'drift', 'finalSpeed', 'lowestClearance', 'finalClearance'];
const FAST_COLUMNS = ['join', 'x', 'z', 'outcome', 'lowestClearance', 'slowestSpeed', 'stepsOverNothing'];

function heading(text) {
  const h = document.createElement('h2');
  h.textContent = text;
  return h;
}

function paragraph(text, className = 'summary') {
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}

function renderPanel(results) {
  const panel = document.createElement('section');
  panel.id = 'collision-results';
  const failed = results.drops.filter((row) => !row.pass).length;
  panel.append(
    paragraph(`Drops: ${results.dropsPassed} of ${results.drops.length} passed`),
    paragraph(failed ? `${failed} failed (red markers)` : 'No failures', 'note'),
    heading('Drop tests'),
    renderResultsTable(results.drops, DROP_COLUMNS),
  );
  for (const { configuration, rows, passed } of results.fast) {
    panel.append(
      heading(`Fast box: ${configuration.name} (${passed} of ${rows.length} passed)`),
      renderResultsTable(rows, FAST_COLUMNS),
    );
  }
  return panel;
}

function logResults(results) {
  console.log(`Collision drops: ${results.dropsPassed} of ${results.drops.length} passed`);
  console.table(results.drops.map((row) => ({ ...row, pass: row.pass ? 'yes' : 'no' })));
  console.log(formatTable(results.drops, DROP_COLUMNS));
  for (const { configuration, rows, passed } of results.fast) {
    console.log(`Fast box, ${configuration.name}: ${passed} of ${rows.length} passed`);
    console.log(formatTable(rows, FAST_COLUMNS));
  }
}

/**
 * Standalone page (?collisiontest): runs the Rapier drop and fast-object tests
 * on the collision mesh, shows the results and marks each drop point.
 */
export async function startCollisionTestPage() {
  const status = document.getElementById('status');
  const viewer = createTrackViewer(document.getElementById('viewer'), { orbit: true });
  const collision = await loadTrackModel(collisionUrl);
  viewer.scene.add(collision);
  viewer.frame(collision);

  await R.init();
  const results = runCollisionTests(R, collision);
  logResults(results);
  viewer.scene.add(createResultMarkers(results.drops));

  const colliderView = createColliderDebugView(collision);
  viewer.scene.add(colliderView.object);
  const toggles = document.createElement('div');
  toggles.id = 'collision-toggles';
  toggles.innerHTML = '<label><input id="collision-mesh-toggle" type="checkbox" /> Draw collision mesh (C)</label>';
  document.body.appendChild(toggles);
  bindDebugToggle(document.getElementById('collision-mesh-toggle'), (enabled) => colliderView.setEnabled(enabled), {
    key: 'c',
    queryParam: 'colliders',
  });

  document.body.appendChild(renderPanel(results));
  status.hidden = true;
}
