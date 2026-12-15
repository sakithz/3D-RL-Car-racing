import { AUDIO } from './audioConfig.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Reads saved settings. Anything missing or malformed falls back to the defaults. */
export function parseSettings(text) {
  const defaults = { muted: false, volume: AUDIO.defaultVolume };
  if (!text) return defaults;
  try {
    const data = JSON.parse(text);
    return {
      muted: typeof data.muted === 'boolean' ? data.muted : defaults.muted,
      volume: typeof data.volume === 'number' && Number.isFinite(data.volume) ? clamp01(data.volume) : defaults.volume,
    };
  } catch {
    return defaults;
  }
}

/** Reads and writes settings through a storage object (localStorage in the browser). */
export function createSettingsStore(storage) {
  let settings = parseSettings(safeGet(storage));
  const save = () => {
    try {
      storage?.setItem(AUDIO.storageKey, JSON.stringify(settings));
    } catch {
      // Private mode or full storage: the setting still applies for this visit.
    }
  };
  return {
    get: () => ({ ...settings }),
    setMuted(muted) {
      settings = { ...settings, muted: Boolean(muted) };
      save();
    },
    setVolume(volume) {
      settings = { ...settings, volume: clamp01(volume) };
      save();
    },
  };
}

function safeGet(storage) {
  try {
    return storage?.getItem(AUDIO.storageKey) ?? null;
  } catch {
    return null;
  }
}
