import { makeSeamlessLoop } from './seamlessLoop.js';

const warned = new Set();

/** One warning per clip, however many times it is asked for. */
export function warnOnce(key, message) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[audio] ${key}: ${message}. That sound stays silent.`);
}

/**
 * Fetches and decodes one clip. Loops are made seamless here (crossfadeSec > 0).
 * Returns null on any failure, after one warning, so the voice stays silent and the game carries on.
 * @returns {Promise<AudioBuffer | null>}
 */
export async function loadClip(ctx, url, key, { crossfadeSec = 0 } = {}) {
  if (!url) {
    warnOnce(key, 'no file in the generated clip map');
    return null;
  }
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const decoded = await ctx.decodeAudioData(await response.arrayBuffer());
    const samples = decoded.getChannelData(0);
    const data = crossfadeSec > 0 ? makeSeamlessLoop(samples, Math.round(crossfadeSec * decoded.sampleRate)) : samples;
    const buffer = ctx.createBuffer(1, data.length, decoded.sampleRate);
    buffer.copyToChannel(data, 0);
    return buffer;
  } catch (error) {
    warnOnce(key, `could not load (${error.message})`);
    return null;
  }
}
