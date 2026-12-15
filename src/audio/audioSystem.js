import { AUDIO, BLOWOFF_CLIPS, CAR_GEARS, EFFECTS, ENGINE_MIX, ENGINE_LOOPS } from './audioConfig.js';
import { CLIP_URLS } from './clipUrls.generated.js';
import { loadClip, warnOnce } from './loadClip.js';
import { estimateRpm } from './rpm.js';
import { createEngineVoices } from './engineVoices.js';
import { createEffectVoices } from './effectVoices.js';
import { blowoffCooldown, isBlowoff } from './engineCues.js';
import { impactVoice, squealLevel, surfaceShares, windLevel } from './effectMix.js';
import { createSettingsStore } from './settings.js';
import { createAudioPanel } from './audioPanel.js';
import { REQUIRED_CLIPS, validateEngineReferences } from './selectionSchema.js';
import { engineMix } from './crossfade.js';

const ONE_SHOT_CLIPS = new Set([...Object.values(BLOWOFF_CLIPS), 'shared/impact_thump', 'shared/wall_scrape']);
/** Metres per second to km/h. A unit conversion, not a tuning value. */
const KMH_PER_MS = 3.6;

/**
 * Wraps a per-frame or per-impact handler so an audio fault is logged once and never reaches the game loop.
 */
function guarded(name, fn) {
  return (arg) => {
    try {
      fn(arg);
    } catch (error) {
      warnOnce(name, `audio ${name} failed (${error.message})`);
    }
  };
}

/**
 * Car audio for the browser. Nothing here touches the physics: it reads the car's state each frame
 * and plays sounds. It starts only after the first key press or click (browser autoplay rule).
 *
 * Usage: const audio = createAudioSystem(); then audio.update(frame) each frame and audio.impact(impact).
 * A missing clip stays silent after one warning. Nothing here throws into the game loop.
 */
export function createAudioSystem({ doc = document, win = window, storage = win.localStorage } = {}) {
  const settings = createSettingsStore(storage);
  const configProblems = validateEngineReferences(ENGINE_LOOPS);
  for (const problem of configProblems) warnOnce(`config:${problem}`, problem);

  let ctx = null;
  let master = null;
  let engines = null;
  let effects = null;
  let ready = false;
  let rpmOverride = null;
  let prevThrottle = 0;
  let lastBlowoffSec = -Infinity;
  let lastMix = [];
  let lastState = null;

  const panel = createAudioPanel(doc, {
    initial: settings.get(),
    onMuteChange(muted) {
      settings.setMuted(muted);
      panel.setMuted(muted);
      applyMaster();
    },
    onVolumeChange(value) {
      settings.setVolume(value);
      applyMaster();
    },
    onRpmOverride(value) {
      rpmOverride = value;
    },
  });

  function applyMaster() {
    if (!master) return;
    const { muted, volume } = settings.get();
    master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, AUDIO.smoothingSec);
  }

  async function begin() {
    if (ctx) return;
    ctx = new (win.AudioContext || win.webkitAudioContext)();
    master = ctx.createGain();
    master.connect(ctx.destination);
    applyMaster();
    const buffers = new Map();
    // Clips that share a file and a crossfade (the R34 and G63 engine loops use the same takes)
    // are decoded once and shared, which halves their memory.
    const loading = new Map();
    await Promise.all(
      REQUIRED_CLIPS.map(async (key) => {
        const crossfadeSec = ONE_SHOT_CLIPS.has(key) ? 0 : AUDIO.loopCrossfadeSec;
        const shareKey = CLIP_URLS[key] + '|' + crossfadeSec;
        if (!loading.has(shareKey)) loading.set(shareKey, loadClip(ctx, CLIP_URLS[key], key, { crossfadeSec }));
        const buffer = await loading.get(shareKey);
        if (buffer) buffers.set(key, buffer);
      }),
    );
    engines = createEngineVoices(ctx, master, buffers);
    effects = createEffectVoices(ctx, master, buffers);
    engines.start();
    effects.start();
    ready = true;
    if (ctx.state === 'suspended') await ctx.resume();
  }

  function arm() {
    const start = () => {
      win.removeEventListener('pointerdown', start);
      win.removeEventListener('keydown', start);
      begin().catch((error) => warnOnce('start', `audio could not start (${error.message})`));
    };
    win.addEventListener('pointerdown', start);
    win.addEventListener('keydown', start);
  }

  win.addEventListener('keydown', (event) => {
    if (event.code !== AUDIO.muteKeyCode || event.ctrlKey || event.metaKey || event.altKey) return;
    const muted = !settings.get().muted;
    settings.setMuted(muted);
    panel.setMuted(muted);
    applyMaster();
  });

  arm();

  return {
    /**
     * Once per frame. `frame` holds the car's state, read only:
     * { carId, speedKmh, throttle, surfaces, sideImpulses }
     */
    update: guarded('update', (frame) => {
      if (!ready) return;
      const { carId, speedKmh, throttle, surfaces, sideImpulses } = frame;
      const gearing = CAR_GEARS[carId];
      if (!gearing) return;
      const estimated = estimateRpm(speedKmh, throttle, gearing);
      const rpm = rpmOverride ?? frame.rpm ?? estimated;
      const now = ctx.currentTime;

      engines.update({ carId, rpm, throttle });
      if (carId in BLOWOFF_CLIPS && isBlowoff(prevThrottle, throttle, rpm, ENGINE_MIX) && blowoffCooldown(now, lastBlowoffSec, ENGINE_MIX)) {
        engines.blowoff(carId, ENGINE_MIX.blowoffGain);
        lastBlowoffSec = now;
      }
      prevThrottle = throttle;

      const shares = surfaceShares(surfaces);
      const squeal = squealLevel(sideImpulses, EFFECTS.slipImpulseFull);
      const levels = {
        squeal,
        gravel: shares.gravel * squeal,
        grass: shares.grass * squeal,
        kerb: shares.kerb * Math.min(1, speedKmh / EFFECTS.kerbFullKmh),
        wind: windLevel(speedKmh, EFFECTS.windStartKmh, EFFECTS.windFullKmh),
      };
      effects.update(levels);

      lastMix = engineMix(rpm, ENGINE_LOOPS[carId] ? Object.entries(ENGINE_LOOPS[carId]).map(([id, l]) => ({ id, referenceRpm: l.referenceRpm })) : [], ENGINE_MIX);
      lastState = { carId, rpm, rpmSource: rpmOverride != null ? 'override' : frame.rpm != null ? 'physics' : 'estimated', throttle, levels, mix: lastMix, audioState: settings.get().muted ? 'muted' : 'playing' };
      panel.render(lastState);
    }),
    /** Called when the car hits something (physics.impact: { type, speed in m/s }). */
    impact: guarded('impact', (impact) => {
      if (!ready || !impact) return;
      effects?.impact(impactVoice(impact.type, impact.speed * KMH_PER_MS, EFFECTS.scrapeMaxKmh));
    }),
    /** Exposed for the debug readout and tests. */
    get state() {
      return lastState;
    },  };
}
