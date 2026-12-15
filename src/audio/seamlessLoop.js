/**
 * Turns a recording into a loop that wraps without a click.
 *
 * The file's own last `crossfadeSamples` continue the sound past the loop point, so the first
 * `crossfadeSamples` of the loop are blended from that continuation into the real start, with an
 * equal-power fade. The result is `samples.length - crossfadeSamples` long.
 * @param {Float32Array} samples
 * @param {number} crossfadeSamples
 * @returns {Float32Array}
 */
export function makeSeamlessLoop(samples, crossfadeSamples) {
  const fade = Math.min(Math.max(0, crossfadeSamples), Math.floor(samples.length / 2));
  const length = samples.length - fade;
  const loop = new Float32Array(length);
  loop.set(samples.subarray(0, length));
  for (let i = 0; i < fade; i++) {
    const angle = (i / fade) * (Math.PI / 2);
    const intoStart = Math.sin(angle);
    const continuation = Math.cos(angle);
    loop[i] = samples[i] * intoStart + samples[length + i] * continuation;
  }
  return loop;
}
