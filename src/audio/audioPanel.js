import { AUDIO, ENGINE_MIX } from './audioConfig.js';
import './audioPanel.css';

const RPM_SLIDER = Object.freeze({ min: 600, max: 8000, step: 10 });
const VOLUME_STEP = 0.05;

/**
 * On-screen sound controls: mute and volume (always shown), and a debug panel toggled with U that
 * shows the RPM, the loop gains and rates, and an RPM override slider for tuning by ear.
 */
export function createAudioPanel(doc, { initial, onMuteChange, onVolumeChange, onRpmOverride }) {
  const root = doc.createElement('div');
  root.id = 'audio-controls';
  root.innerHTML = `
    <button type="button" data-audio="mute" aria-pressed="false">Mute (M)</button>
    <label>Volume <input type="range" min="0" max="1" step="${VOLUME_STEP}" value="${initial.volume}" data-audio="volume" /></label>
  `;
  const debug = doc.createElement('div');
  debug.id = 'audio-debug';
  debug.hidden = true;
  debug.innerHTML = `
    <div class="audio-debug-title">Engine sound (U to hide)</div>
    <pre data-audio="readout"></pre>
    <label><input type="checkbox" data-audio="override-on" /> Override RPM</label>
    <label>RPM <input type="range" min="${RPM_SLIDER.min}" max="${RPM_SLIDER.max}" step="${RPM_SLIDER.step}" value="${RPM_SLIDER.min}" data-audio="override-rpm" disabled /></label>
  `;
  doc.body.append(root, debug);

  const muteButton = root.querySelector('[data-audio="mute"]');
  const volume = root.querySelector('[data-audio="volume"]');
  const readout = debug.querySelector('[data-audio="readout"]');
  const overrideOn = debug.querySelector('[data-audio="override-on"]');
  const overrideRpm = debug.querySelector('[data-audio="override-rpm"]');

  const paintMute = (muted) => {
    muteButton.setAttribute('aria-pressed', String(muted));
    muteButton.textContent = muted ? 'Unmute (M)' : 'Mute (M)';
  };
  paintMute(initial.muted);
  muteButton.addEventListener('click', () => onMuteChange(muteButton.getAttribute('aria-pressed') !== 'true'));
  volume.addEventListener('input', () => onVolumeChange(Number(volume.value)));

  const pushOverride = () => {
    onRpmOverride(overrideOn.checked ? Number(overrideRpm.value) : null);
    overrideRpm.disabled = !overrideOn.checked;
  };
  overrideOn.addEventListener('change', pushOverride);
  overrideRpm.addEventListener('input', pushOverride);

  window.addEventListener('keydown', (event) => {
    if (event.code !== AUDIO.debugKeyCode || event.ctrlKey || event.metaKey || event.altKey) return;
    debug.hidden = !debug.hidden;
  });

  return {
    setMuted: paintMute,
    setVolume(value) {
      volume.value = String(value);
    },
    /** Shows the current sound state in the debug readout. Cheap enough to call every frame. */
    render(state) {
      if (debug.hidden) return;
      const loops = state.mix
        .map((m) => `  ${m.id.padEnd(5)} gain ${m.gain.toFixed(2)}  rate ${m.rate.toFixed(2)}`)
        .join('\n');
      readout.textContent = [
        `car ${state.carId}   ${state.audioState}`,
        `RPM ${Math.round(state.rpm)} (${state.rpmSource})`,
        `throttle ${state.throttle.toFixed(2)}  blow-off range from ${ENGINE_MIX.blowoffRpm} RPM`,
        `effects squeal ${state.levels.squeal.toFixed(2)}  gravel ${state.levels.gravel.toFixed(2)}  grass ${state.levels.grass.toFixed(2)}  kerb ${state.levels.kerb.toFixed(2)}  wind ${state.levels.wind.toFixed(2)}`,
        'engine loops:',
        loops,
      ].join('\n');
    },
  };
}
