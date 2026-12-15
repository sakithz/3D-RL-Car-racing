import { EFFECTS } from './audioConfig.js';
import { createLoopVoice, createOneShotVoice } from './voices.js';

/** Clip key for each looping effect, and its gain when fully on. */
const LOOPS = Object.freeze({
  squeal: { clip: 'shared/tyre_squeal_loop', gain: EFFECTS.squealGain },
  gravel: { clip: 'shared/skid_gravel_loop', gain: EFFECTS.gravelGain },
  grass: { clip: 'shared/skid_grass_loop', gain: EFFECTS.grassGain },
  kerb: { clip: 'shared/kerb_rumble_loop', gain: EFFECTS.kerbGain },
  wind: { clip: 'shared/wind_loop', gain: EFFECTS.windGain },
});

const IMPACTS = Object.freeze({
  thump: { clip: 'shared/impact_thump', gain: EFFECTS.thumpGain },
  scrape: { clip: 'shared/wall_scrape', gain: EFFECTS.scrapeGain },
});

/**
 * Tyre, skid, kerb and wind loops, plus impact one-shots. Every loop runs all the time at gain 0 when
 * it is not needed, so starting one is a gain change and never a glitch.
 * @param {Map<string, AudioBuffer>} buffers
 */
export function createEffectVoices(ctx, destination, buffers) {
  const bus = ctx.createGain();
  bus.gain.value = 1;
  bus.connect(destination);
  const loops = Object.fromEntries(
    Object.entries(LOOPS).map(([name, { clip }]) => [name, createLoopVoice(ctx, bus, buffers.get(clip) ?? null)]),
  );
  const impacts = Object.fromEntries(
    Object.entries(IMPACTS).map(([name, { clip, gain }]) => [name, { voice: createOneShotVoice(ctx, bus, buffers.get(clip) ?? null), gain }]),
  );
  return {
    start() {
      for (const loop of Object.values(loops)) loop.start();
    },
    /**
     * @param {{ squeal: number, gravel: number, grass: number, kerb: number, wind: number }} levels 0 to 1 each
     */
    update(levels) {
      for (const [name, { gain }] of Object.entries(LOOPS)) {
        loops[name].setGain(gain * (levels[name] ?? 0));
      }
    },
    impact(kind) {
      const item = impacts[kind];
      item?.voice.play(item.gain);
    },
  };
}
