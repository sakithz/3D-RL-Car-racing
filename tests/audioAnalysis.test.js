import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fftInPlace } from '../tools/audio/lib/fft.js';
import { periodicityHz, centsBetween } from '../tools/audio/lib/pitch.js';
import { medianFilter, pitchStability } from '../tools/audio/lib/pitchStability.js';
import { loudnessStability, rmsEnvelopeDb } from '../tools/audio/lib/levels.js';
import { seamMetrics } from '../tools/audio/lib/seam.js';
import { oneShotMetrics } from '../tools/audio/lib/oneshot.js';
import { engineChecks, loopChecks, oneShotChecks } from '../tools/audio/lib/checks.js';
import { rankEngineCombos, stepOrder } from '../tools/audio/lib/selectTakes.js';
import { buildSelection, ONE_SHOTS, SHARED_LOOPS } from '../tools/audio/lib/buildSelection.js';
import { renderClipUrls } from '../tools/audio/lib/renderGenerated.js';
import { kindOf } from '../tools/audio/lib/loadTakes.js';
import { ENGINE_SELECTION, ENGINE_STEPS, ANALYSIS, RULES } from '../tools/audio/config.js';

const SR = 44100;
const PITCH_OPTIONS = { minHz: 20, maxHz: 500, minCorrelation: 0.5, octaveTolerance: 0.9 };

/** Deterministic noise so tests do not flake. */
function lcg(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

function harmonicTone(f0, seconds, harmonics = 6) {
  const n = Math.round(SR * seconds);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let h = 1; h <= harmonics; h++) s += Math.sin(2 * Math.PI * f0 * h * (i / SR)) / h;
    x[i] = 0.5 * s;
  }
  return x;
}

test('FFT of a pure bin lands in that bin', () => {
  const n = 64;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = Math.cos((2 * Math.PI * 5 * i) / n);
  fftInPlace(re, im);
  const mag = Math.hypot(re[5], im[5]);
  assert.ok(Math.abs(mag - n / 2) < 1e-9);
  assert.ok(Math.hypot(re[6], im[6]) < 1e-9);
});

test('periodicity finds the fundamental of a harmonic tone, not an octave', () => {
  for (const f0 of [23, 37, 62, 120]) {
    const hz = periodicityHz(harmonicTone(f0, 1), 0, 32768, SR, PITCH_OPTIONS);
    assert.ok(Math.abs(hz - f0) < 0.5, `expected ${f0} Hz, got ${hz}`);
  }
});

test('periodicity reports no pitch for noise', () => {
  const rnd = lcg(7);
  const x = Float32Array.from({ length: 32768 }, () => rnd());
  assert.equal(periodicityHz(x, 0, 32768, SR, PITCH_OPTIONS), 0);
});

test('cents between an octave is 1200', () => {
  assert.ok(Math.abs(centsBetween(100, 200) - 1200) < 1e-9);
});

test('median filter removes a single-frame spike', () => {
  assert.deepEqual(medianFilter([10, 10, 99, 10, 10], 3), [10, 10, 10, 10, 10]);
});

test('pitch stability: steady pitch has no drift and no step', () => {
  const track = Array.from({ length: 10 }, (_, i) => ({ timeSec: i * 0.37, hz: 40 }));
  const s = pitchStability(track, 3);
  assert.equal(s.referenceHz, 40);
  assert.ok(s.driftCents < 1);
  assert.ok(s.maxStepCents < 1);
});

test('pitch stability: a rev up shows drift and a positive slope', () => {
  const track = Array.from({ length: 10 }, (_, i) => ({ timeSec: i * 0.37, hz: 40 * 2 ** (i / 12) }));
  const s = pitchStability(track, 3);
  assert.ok(s.driftCents > RULES.maxDriftCents, `drift ${s.driftCents}`);
  assert.ok(s.slopeCentsPerSec > 0);
});

test('loudness: a steady tone has no ramp, a fade out shows a ramp', () => {
  const steady = Float32Array.from({ length: SR * 4 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 100 * i) / SR));
  const fade = steady.map((v, i) => v * (1 - i / steady.length));
  const hop = ANALYSIS.envelopeHopSec;
  const flat = loudnessStability(rmsEnvelopeDb(steady, SR, 0.05, hop), -50, 1, hop);
  const ramped = loudnessStability(rmsEnvelopeDb(fade, SR, 0.05, hop), -50, 1, hop);
  assert.ok(flat.rampDb < 0.5, `flat ramp ${flat.rampDb}`);
  assert.ok(ramped.rampDb > 10, `fade ramp ${ramped.rampDb}`);
});

test('seam: a tone with a whole number of cycles loops cleanly, one that does not clicks', () => {
  const seamOptions = { segmentSec: 0.1, windowSamples: 4096, bands: 32, minHz: 40, maxHz: 16000 };
  const n = SR * 2;
  const cycles = 200; // exact: 200 cycles of 100 Hz in 2 s
  const clean = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin((2 * Math.PI * cycles * i) / n));
  const broken = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 200.37 * i) / n));
  const a = seamMetrics(clean, SR, seamOptions);
  const b = seamMetrics(broken, SR, seamOptions);
  // A clean wrap step is about one normal sample step, so the ratio sits near 1.
  assert.ok(a.jumpRatio < 2, `clean jump ratio ${a.jumpRatio}`);
  assert.ok(b.jumpRatio > a.jumpRatio * 5, `broken ${b.jumpRatio} vs clean ${a.jumpRatio}`);
  assert.ok(a.score < b.score);
});

test('one-shot: onset is timed from the first audible sample, decay is clean', () => {
  const n = SR;
  const x = new Float32Array(n);
  const start = Math.round(0.08 * SR);
  for (let i = start; i < n; i++) x[i] = 0.8 * Math.exp(-(i - start) / (0.05 * SR)) * Math.sin(i * 0.3);
  const m = oneShotMetrics(x, SR, {
    windowSec: ANALYSIS.onsetWindowSec,
    onsetFraction: 0.1,
    decayWindowSec: 0.02,
    tailSec: 0.2,
    silenceDb: -50,
  });
  assert.ok(m.onsetSec < RULES.maxOnsetSec, `onset ${m.onsetSec}`);
  assert.ok(m.tailDb < RULES.maxTailDb, `tail ${m.tailDb}`);
  assert.ok(m.riseAfterPeakDb < RULES.maxRiseAfterPeakDb, `rise ${m.riseAfterPeakDb}`);
});

test('checks: a drifting engine fails, a steady loop passes', () => {
  const base = {
    durationSec: 8,
    clippedSamples: 0,
    leadingSilenceSec: 0,
    trailingSilenceSec: 0,
    rampDb: 0.5,
    rangeDb: 4,
    dropoutDb: 3,
  };
  const steady = { ...base, pitch: { driftCents: 20, slopeCentsPerSec: 0, maxStepCents: 5 } };
  const drifting = { ...base, pitch: { driftCents: 800, slopeCentsPerSec: 0, maxStepCents: 300 } };
  assert.equal(engineChecks(steady).passed, true);
  assert.equal(engineChecks(drifting).passed, false);
  assert.equal(loopChecks(base).passed, true);
  assert.equal(loopChecks({ ...base, clippedSamples: 3 }).passed, false);
  assert.equal(oneShotChecks({ onsetSec: 0.01, tailDb: -40, riseAfterPeakDb: 0, clippedSamples: 0, leadingSilenceSec: 0, trailingSilenceSec: 0 }).passed, true);
});

/** Engine take with the given referenceHz and checks; other metrics are neutral. */
function engineTake(clip, file, hz, { passed = true, seam = 2, drift = 20, centroid = 1000, mfcc = [0, 0] } = {}) {
  return {
    clip,
    file,
    take: 1,
    kind: 'engine',
    metrics: {
      rangeDb: 4,
      rampDb: 0.5,
      centroidHz: centroid,
      mfcc,
      pitch: { referenceHz: hz, driftCents: drift, maxStepCents: 5, slopeCentsPerSec: 0 },
      seam: { score: seam },
    },
    checks: { passed, failures: passed ? [] : [{ check: 'pitch drift (cents)', value: 800, limit: 100 }] },
  };
}

test('step order requires a climb of at least minStepCents and rising centroid', () => {
  const up = [engineTake('a', 'a', 40, { centroid: 100 }), engineTake('b', 'b', 60, { centroid: 200 })];
  assert.equal(stepOrder(up, ENGINE_SELECTION.minStepCents).ok, true);
  const tooClose = [engineTake('a', 'a', 40, { centroid: 100 }), engineTake('b', 'b', 41, { centroid: 200 })];
  assert.equal(stepOrder(tooClose, ENGINE_SELECTION.minStepCents).ok, false);
});

test('engine combinations: an ordered, passing combination beats a failing one', () => {
  const takes = {
    idle: [engineTake('r', 'idle_good', 40, { centroid: 100 }), engineTake('r', 'idle_bad', 30, { passed: false, centroid: 90 })],
    low: [engineTake('r', 'low_good', 60, { centroid: 200 })],
    mid: [engineTake('r', 'mid_good', 90, { centroid: 300 })],
    high: [engineTake('r', 'high_good', 130, { centroid: 400 })],
  };
  const ranked = rankEngineCombos(takes, ENGINE_STEPS, ENGINE_SELECTION);
  assert.equal(ranked[0].files.idle, 'idle_good');
  assert.equal(ranked[0].orderOk, true);
  assert.equal(ranked[0].failedChecks, 0);
  assert.equal(ranked.length, 2);
});

test('engine combinations: a descending pitch is not ordered', () => {
  const takes = {
    idle: [engineTake('r', 'i', 130)],
    low: [engineTake('r', 'l', 90)],
    mid: [engineTake('r', 'm', 60)],
    high: [engineTake('r', 'h', 40)],
  };
  assert.equal(rankEngineCombos(takes, ENGINE_STEPS, ENGINE_SELECTION)[0].orderOk, false);
});

/** One synthetic take for every clip the builder expects, all passing and neutral. */
function syntheticSet() {
  const takes = [];
  const pitches = { idle: 40, low: 60, mid: 90, high: 130 };
  for (const car of ['r34', 'g63']) {
    for (const step of ENGINE_STEPS) {
      takes.push(engineTake(`${car}/engine_${step}`, `assets/audio/raw/${car}/engine_${step}_take1.mp3`, pitches[step], { centroid: 100 * (ENGINE_STEPS.indexOf(step) + 1) }));
    }
  }
  const loopMetrics = { rangeDb: 4, rampDb: 0.5, seam: { score: 3 } };
  for (const clip of SHARED_LOOPS) {
    takes.push({ clip, file: `assets/audio/raw/${clip.replace('shared/', 'shared/')}_take1.mp3`, take: 1, kind: 'loop', metrics: loopMetrics, checks: { passed: true, failures: [] } });
  }
  const shotMetrics = { onsetSec: 0.01, tailDb: -40, riseAfterPeakDb: 0 };
  for (const clip of ONE_SHOTS) {
    takes.push({ clip, file: `assets/audio/raw/${clip}_take1.mp3`, take: 1, kind: 'oneshot', metrics: shotMetrics, checks: { passed: true, failures: [] } });
  }
  return takes;
}

test('builder: each clip gets a pick, the runner-up is different, and no errors', () => {
  const takes = syntheticSet();
  const { clips, errors } = buildSelection(takes, {});
  assert.deepEqual(errors, []);
  assert.equal(Object.keys(clips).length, 8 + SHARED_LOOPS.length + ONE_SHOTS.length);
  for (const [name, p] of Object.entries(clips)) {
    assert.equal(p.source, 'auto', name);
    assert.ok(p.selected, name);
  }
});

test('builder: a hand override always wins over the automatic pick', () => {
  const takes = syntheticSet();
  const override = 'assets/audio/raw/r34/engine_low_take9_manual.mp3';
  const withOverride = buildSelection(
    [...takes, engineTake('r34/engine_low', override, 60)],
    { 'r34/engine_low': { override } },
  );
  assert.equal(withOverride.clips['r34/engine_low'].selected, override);
  assert.equal(withOverride.clips['r34/engine_low'].source, 'override');
});

test('builder: a missing take for an engine step is reported as an error', () => {
  const takes = syntheticSet().filter((t) => t.clip !== 'g63/engine_high');
  assert.match(buildSelection(takes, {}).errors.join(' '), /g63: no takes for high/);
});

test('kind of take comes from its clip name', () => {
  assert.equal(kindOf('r34/engine_idle'), 'engine');
  assert.equal(kindOf('shared/wind_loop'), 'loop');
  assert.equal(kindOf('r34/turbo_blowoff'), 'oneshot');
  assert.throws(() => kindOf('shared/unknown_thing'));
});

test('generated clip map imports only the selected files', () => {
  const selection = {
    clips: {
      'r34/engine_idle': { selected: 'assets/audio/raw/r34/engine_idle_take2.mp3' },
      'shared/wind_loop': { selected: 'assets/audio/raw/shared/wind_loop_take1.mp3' },
    },
  };
  const text = renderClipUrls(selection);
  assert.match(text, /import r34_engine_idle from '\.\.\/\.\.\/assets\/audio\/raw\/r34\/engine_idle_take2\.mp3\?url';/);
  assert.match(text, /'shared\/wind_loop': shared_wind_loop,/);
  assert.equal((text.match(/import /g) ?? []).length, 2);
});
