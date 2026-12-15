import { AUDIO } from './audioConfig.js';

const SILENT = Object.freeze({ start() {}, setGain() {}, setRate() {}, play() {} });

/**
 * A looping sound with a gain and a playback rate, both smoothed so nothing steps.
 * A missing buffer gives a silent voice with the same interface.
 */
export function createLoopVoice(ctx, destination, buffer) {
  if (!buffer) return SILENT;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(destination);
  let source = null;
  let rate = 1;
  return {
    start() {
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = rate;
      source.connect(gain);
      source.start();
    },
    setGain(value) {
      gain.gain.setTargetAtTime(value, ctx.currentTime, AUDIO.smoothingSec);
    },
    setRate(value) {
      rate = value;
      source?.playbackRate.setTargetAtTime(value, ctx.currentTime, AUDIO.smoothingSec);
    },
  };
}

/** A sound that plays once each time play() is called, at the given gain. */
export function createOneShotVoice(ctx, destination, buffer) {
  if (!buffer) return SILENT;
  return {
    play(gainValue) {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = gainValue;
      source.connect(gain).connect(destination);
      source.start();
    },
  };
}
