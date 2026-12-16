/**
 * Side panel for the RL debug viewer: live observation with contract names,
 * last action, reward per decision, termination reason, lap progress, and
 * replay / recorder controls.
 */
import { DEBUG_SNAPSHOT_CONFIG, formatNumber } from './debugSnapshot.js';
import { OBSERVATION_NAMES } from '../rl/obsBuilder.js';

/** Panel sizing and text constants. */
export const DEBUG_PANEL_CONFIG = Object.freeze({
  panelId: 'rl-debug-panel',
  observationDecimals: DEBUG_SNAPSHOT_CONFIG.observationDecimals,
  title: 'RL debug',
  liveLabel: 'Live',
  replayLabel: 'Replay',
  pausedLabel: 'Paused',
  pausedSuffix: ' (paused)',
  replaySuffix: ' (replay)',
  replayDone: 'Replay finished',
  liveDone: 'Episode ended',
  saveFilename: 'rl-episode.json',
  acceptFileTypes: '.json,application/json',
  emptyReason: DEBUG_SNAPSHOT_CONFIG.noTerminationReason,
  controlsHint: 'WASD / arrows drive · Space brake · R reset',
});

function element(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'text') node.textContent = value;
    else if (name === 'className') node.className = value;
    else node.setAttribute(name, value);
  }
  for (const child of children) node.append(child);
  return node;
}

function row(label, valueNode) {
  return element('div', { className: 'rl-debug-row' }, [
    element('span', { className: 'rl-debug-label', text: label }),
    valueNode,
  ]);
}

/**
 * @param {HTMLElement} root container the panel is appended to
 * @param {object} handlers
 * @param {() => void} [handlers.onTogglePause]
 * @param {() => void} [handlers.onReset]
 * @param {() => void} [handlers.onRecordNew]
 * @param {() => void} [handlers.onSave]
 * @param {(episode: object, filename: string) => void} [handlers.onLoadReplay]
 * @param {(text: string, filename: string) => void} [handlers.onLoadReplayText]
 * @param {(message: string) => void} [handlers.onError]
 * @param {typeof DEBUG_PANEL_CONFIG} [config]
 */
export function createDebugPanel(root, handlers = {}, config = DEBUG_PANEL_CONFIG) {
  const panel = element('aside', { id: config.panelId, className: 'rl-debug-panel', 'aria-label': 'RL debug panel' });
  const title = element('h2', { className: 'rl-debug-title', text: config.title });
  const status = element('div', { className: 'rl-debug-status', text: config.liveLabel });

  const progress = {
    s: element('span', { className: 'rl-debug-value', text: '0.00 m' }),
    sMax: element('span', { className: 'rl-debug-value', text: '0.00 m' }),
    laps: element('span', { className: 'rl-debug-value', text: '0' }),
    wrongWay: element('span', { className: 'rl-debug-value', text: 'no' }),
  };
  const progressBox = element('section', { className: 'rl-debug-section' }, [
    element('h3', { text: 'Lap progress' }),
    row('s', progress.s),
    row('sMax', progress.sMax),
    row('lap count', progress.laps),
    row('wrongWay', progress.wrongWay),
  ]);

  const lastAction = element('span', { className: 'rl-debug-value', text: '[0.000, 0.000]' });
  const reward = element('span', { className: 'rl-debug-value', text: '0.0000' });
  const totalReward = element('span', { className: 'rl-debug-value', text: '0.0000' });
  const termination = element('span', { className: 'rl-debug-value', text: config.emptyReason });
  const decision = element('span', { className: 'rl-debug-value', text: '0' });
  const decisionBox = element('section', { className: 'rl-debug-section' }, [
    element('h3', { text: 'Decision' }),
    row('decision', decision),
    row('last action', lastAction),
    row('reward', reward),
    row('total reward', totalReward),
    row('termination', termination),
  ]);

  const observationRows = OBSERVATION_NAMES.map((name, index) => {
    const value = element('td', { className: 'rl-debug-obs-value', text: formatNumber(0, config.observationDecimals) });
    const tr = element('tr', {}, [
      element('td', { className: 'rl-debug-obs-index', text: String(index) }),
      element('td', { className: 'rl-debug-obs-name', text: name }),
      value,
    ]);
    return { name, value, row: tr, index };
  });
  const table = element('table', { className: 'rl-debug-observation' }, [
    element('thead', {}, [
      element('tr', {}, [
        element('th', { text: '#' }),
        element('th', { text: 'observation' }),
        element('th', { text: 'value' }),
      ]),
    ]),
    element('tbody', {}, observationRows.map(({ row: tr }) => tr)),
  ]);
  const observationBox = element('section', { className: 'rl-debug-section' }, [
    element('h3', { text: `Observation (${OBSERVATION_NAMES.length})` }),
    table,
  ]);

  const pauseButton = element('button', { type: 'button', text: 'Pause' });
  const resetButton = element('button', { type: 'button', text: 'Reset live' });
  const recordButton = element('button', { type: 'button', text: 'New recording' });
  const saveButton = element('button', { type: 'button', text: 'Save episode' });
  const fileInput = element('input', {
    type: 'file',
    accept: config.acceptFileTypes,
    className: 'rl-debug-file',
  });
  const loadLabel = element('label', { className: 'rl-debug-load' }, ['Load replay ', fileInput]);
  const controls = element('section', { className: 'rl-debug-section rl-debug-controls' }, [
    element('h3', { text: 'Record / replay' }),
    element('div', { className: 'rl-debug-buttons' }, [pauseButton, resetButton, recordButton, saveButton]),
    loadLabel,
    element('div', { className: 'rl-debug-hint', text: config.controlsHint }),
  ]);

  panel.append(title, status, progressBox, decisionBox, observationBox, controls);
  root.append(panel);

  const reportError = (message) => {
    if (handlers.onError) handlers.onError(message);
    else console.error(message);
  };

  pauseButton.addEventListener('click', () => handlers.onTogglePause?.());
  resetButton.addEventListener('click', () => handlers.onReset?.());
  recordButton.addEventListener('click', () => handlers.onRecordNew?.());
  saveButton.addEventListener('click', () => handlers.onSave?.());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (handlers.onLoadReplayText) handlers.onLoadReplayText(text, file.name);
      else handlers.onLoadReplay?.(JSON.parse(text), file.name);
    } catch (error) {
      reportError(error.message);
      setStatus(`Replay load failed: ${error.message}`);
    } finally {
      fileInput.value = '';
    }
  });

  let statusText = config.liveLabel;
  let paused = false;

  function setStatus(text) {
    statusText = text;
    status.textContent = paused ? `${text}${config.pausedSuffix}` : text;
  }

  function setPaused(value) {
    paused = Boolean(value);
    pauseButton.textContent = paused ? 'Resume' : 'Pause';
    status.textContent = paused ? `${statusText}${config.pausedSuffix}` : statusText;
  }

  function setSaveEnabled(enabled) {
    saveButton.disabled = !enabled;
  }

  function update(snapshot) {
    progress.s.textContent = snapshot.progressText.s;
    progress.sMax.textContent = snapshot.progressText.sMax;
    progress.laps.textContent = snapshot.progressText.laps;
    progress.wrongWay.textContent = snapshot.progressText.wrongWay;
    progress.wrongWay.classList.toggle('is-warning', snapshot.progress.wrongWay);
    decision.textContent = String(snapshot.decisionIndex);
    lastAction.textContent = snapshot.lastActionText;
    reward.textContent = snapshot.rewardText;
    totalReward.textContent = formatNumber(snapshot.totalReward, DEBUG_SNAPSHOT_CONFIG.rewardDecimals);
    termination.textContent = snapshot.terminationText;
    termination.classList.toggle('is-ending', Boolean(snapshot.terminationReason));
    for (const rowEntry of observationRows) {
      rowEntry.value.textContent = formatNumber(
        snapshot.observation[rowEntry.index],
        config.observationDecimals,
      );
    }
  }

  return {
    element: panel,
    update,
    setStatus,
    setPaused,
    setSaveEnabled,
    get status() {
      return statusText;
    },
    dispose() {
      panel.remove();
    },
  };
}
