import { execFileSync } from 'node:child_process';

const BYTES_PER_SAMPLE = 4;

/**
 * Decode an audio file to mono float32 samples with ffmpeg.
 * Throws a readable error when ffmpeg is missing or the file cannot be read.
 * @returns {Float32Array}
 */
export function decodeToMono(path, sampleRateHz) {
  let buffer;
  try {
    buffer = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(sampleRateHz), '-f', 'f32le', '-'],
      { maxBuffer: 512 * 1024 * 1024 },
    );
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('ffmpeg is not on PATH. Install it and try again.');
    throw new Error(`ffmpeg could not decode ${path}: ${error.message}`);
  }
  const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  return new Float32Array(bytes, 0, Math.floor(bytes.byteLength / BYTES_PER_SAMPLE));
}
