import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { estimateRpm, gearFor } from '../src/audio/rpm.js';
import { equalPowerGains, engineMix } from '../src/audio/crossfade.js';
import { makeSeamlessLoop } from '../src/audio/seamlessLoop.js';
import { throttleGain, isBlowoff, blowoffCooldown } from '../src/audio/engineCues.js';
import { squealLevel, surfaceShares, windLevel, impactVoice } from '../src/audio/effectMix.js';
import { parseSettings, createSettingsStore } from '../src/audio/settings.js';
import { validateSelection, validateEngineReferences, REQUIRED_CLIPS } from '../src/audio/selectionSchema.js';
import { AUDIO, CAR_GEARS, ENGINE_LOOPS, ENGINE_MIX, EFFECTS } from '../src/audio/audioConfig.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(root + path, 'utf8'));

const gearing = { idleRpm: 900, redlineRpm: 7200, gearTopKmh: [60, 105, 150, 195, 240, 300], firstGearRevShare: 0.45, shiftPointShare: 0.4 };

test('gears follow the handover speeds', () => {
  assert.equal(gearFor(0, gearing.gearTopKmh), 1);
  assert.equal(gearFor(60, gearing.gearTopKmh), 2);
  assert.equal(gearFor(-200, gearing.gearTopKmh), 5, 'reverse uses speed magnitude');
  assert.equal(gearFor(400, gearing.gearTopKmh), 6, 'above the last top speed is the top gear');
});

test('RPM estimate: stopped at idle with no throttle, revs with throttle in first gear', () => {
  assert.equal(estimateRpm(0, 0, gearing), 900);
  assert.ok(estimateRpm(0, 1, gearing) > estimateRpm(0, 0.2, gearing));
});

test('RPM estimate stays between idle and redline for any speed and throttle', () => {
  for (let speed = 0; speed <= 320; speed += 7) {
    for (const throttle of [0, 0.5, 1]) {
      const rpm = estimateRpm(speed, throttle, gearing);
      assert.ok(rpm >= gearing.idleRpm - 1e-9 && rpm <= gearing.redlineRpm + 1e-9, `${speed} km/h ${throttle}: ${rpm}`);
    }
  }
});

test('RPM estimate rises with speed inside a gear and drops at the upshift', () => {
  assert.ok(estimateRpm(100, 1, gearing) > estimateRpm(70, 1, gearing));
  assert.ok(estimateRpm(105, 1, gearing) < estimateRpm(104, 1, gearing), 'upshift lowers the RPM');
});

test('equal-power gains keep total power constant', () => {
  for (let t = 0; t <= 1; t += 0.05) {
    const { from, to } = equalPowerGains(t);
    assert.ok(Math.abs(from * from + to * to - 1) < 1e-12, `t=${t}`);
  }
  assert.equal(equalPowerGains(0).from, 1);
  assert.equal(equalPowerGains(1).to, 1);
});

const loops = [
  { id: 'low', referenceRpm: 2000 },
  { id: 'idle', referenceRpm: 700 },
  { id: 'high', referenceRpm: 6000 },
  { id: 'mid', referenceRpm: 3500 },
];
const limits = { rateMin: 0.25, rateMax: 4 };

test('engine mix: two loops either side of the RPM share it, the rest are silent', () => {
  const mix = engineMix(1350, loops, limits);
  const audible = mix.filter((m) => m.gain > 0).map((m) => m.id).sort();
  assert.deepEqual(audible, ['idle', 'low']);
  const total = mix.reduce((s, m) => s + m.gain * m.gain, 0);
  assert.ok(Math.abs(total - 1) < 1e-12);
});

test('engine mix: below the lowest and above the highest loop, that loop plays alone', () => {
  assert.equal(engineMix(100, loops, limits).find((m) => m.id === 'idle').gain, 1);
  assert.equal(engineMix(9000, loops, limits).find((m) => m.id === 'high').gain, 1);
});

test('engine mix: playback rate is RPM over reference, clamped', () => {
  const rate = engineMix(1400, [{ id: 'a', referenceRpm: 700 }], limits)[0].rate;
  assert.equal(rate, 2);
  assert.equal(engineMix(100000, [{ id: 'a', referenceRpm: 700 }], limits)[0].rate, limits.rateMax);
  assert.equal(engineMix(1, [{ id: 'a', referenceRpm: 700 }], limits)[0].rate, limits.rateMin);
});

test('seamless loop: shorter by the crossfade, and its wrap step is no bigger than a normal step', () => {
  const n = 44100 * 2;
  const crossfade = 4410;
  const samples = Float32Array.from({ length: n }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 3.37 * i) / 44100));
  const loop = makeSeamlessLoop(samples, crossfade);
  assert.equal(loop.length, n - crossfade);
  const wrap = Math.abs(loop[loop.length - 1] - loop[0]);
  let steps = 0;
  for (let i = 1; i < loop.length; i++) steps += Math.abs(loop[i] - loop[i - 1]);
  const typical = steps / (loop.length - 1);
  assert.ok(wrap < typical * 3, `wrap ${wrap} vs typical step ${typical}`);
});

test('seamless loop: the first sample continues from the file past the loop point', () => {
  const samples = Float32Array.from({ length: 1000 }, (_, i) => i / 1000);
  const loop = makeSeamlessLoop(samples, 100);
  assert.equal(loop.length, 900);
  assert.ok(Math.abs(loop[0] - samples[900]) < 1e-6);
});

test('engine cues: throttle sets the bus gain, lift-off is quieter', () => {
  assert.equal(throttleGain(0, ENGINE_MIX), ENGINE_MIX.liftOffGain);
  assert.equal(throttleGain(1, ENGINE_MIX), ENGINE_MIX.onThrottleGain);
  assert.ok(throttleGain(0.2, ENGINE_MIX) > throttleGain(0, ENGINE_MIX));
});

test('blow-off fires on a sharp lift at high RPM only', () => {
  assert.equal(isBlowoff(1, 0, ENGINE_MIX.blowoffRpm, ENGINE_MIX), true);
  assert.equal(isBlowoff(1, 0, ENGINE_MIX.blowoffRpm - 1, ENGINE_MIX), false, 'too low an RPM');
  assert.equal(isBlowoff(0.4, 0, 6000, ENGINE_MIX), false, 'not a sharp enough lift');
  assert.equal(blowoffCooldown(5, 4.5, ENGINE_MIX), false);
  assert.equal(blowoffCooldown(6, 4.5, ENGINE_MIX), true);
});

test('effect levels: squeal from the largest side impulse, skid and kerb from surfaces, wind from speed', () => {
  assert.equal(squealLevel([null, 0, 0, 0], EFFECTS.slipImpulseFull), 0);
  assert.equal(squealLevel([0, -EFFECTS.slipImpulseFull * 2, 0, null], EFFECTS.slipImpulseFull), 1);
  assert.deepEqual(surfaceShares(['grass', 'gravel', 'asphalt', null]), { grass: 0.25, gravel: 0.25, kerb: 0 });
  assert.equal(windLevel(EFFECTS.windStartKmh, EFFECTS.windStartKmh, EFFECTS.windFullKmh), 0);
  assert.equal(windLevel(EFFECTS.windFullKmh + 50, EFFECTS.windStartKmh, EFFECTS.windFullKmh), 1);
  assert.equal(impactVoice('wall', 30, EFFECTS.scrapeMaxKmh), 'scrape');
  assert.equal(impactVoice('wall', 120, EFFECTS.scrapeMaxKmh), 'thump');
  assert.equal(impactVoice('trees', 30, EFFECTS.scrapeMaxKmh), 'thump');
});

test('settings: parse defaults, clamp volume, reject bad JSON', () => {
  assert.deepEqual(parseSettings(null), { muted: false, volume: AUDIO.defaultVolume });
  assert.deepEqual(parseSettings('{"muted":true,"volume":3}'), { muted: true, volume: 1 });
  assert.deepEqual(parseSettings('not json'), { muted: false, volume: AUDIO.defaultVolume });
});

test('settings store: writes through the storage object and survives a full store', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const store = createSettingsStore(storage);
  store.setMuted(true);
  store.setVolume(0.25);
  assert.deepEqual(JSON.parse(data.get(AUDIO.storageKey)), { muted: true, volume: 0.25 });
  assert.deepEqual(createSettingsStore(storage).get(), { muted: true, volume: 0.25 });
  const broken = createSettingsStore({ getItem: () => null, setItem: () => { throw new Error('full'); } });
  assert.doesNotThrow(() => broken.setVolume(0.5));
});

test('config: every engine step has a reference RPM and a gearing entry for each car', () => {
  assert.deepEqual(validateEngineReferences(ENGINE_LOOPS), []);
  for (const car of Object.keys(ENGINE_LOOPS)) assert.ok(CAR_GEARS[car], car);
});

test('selection: the committed selection covers every clip the game plays and matches the manifest', () => {
  const problems = validateSelection(readJson('assets/audio/selection.json'), readJson('assets/audio/generatedManifest.json'));
  assert.deepEqual(problems, []);
  assert.ok(REQUIRED_CLIPS.length >= 13);
});

test('selection: a missing clip or a file outside the manifest is reported', () => {
  const manifest = { clips: [{ name: 'x', file: 'assets/audio/raw/a.mp3' }] };
  const problems = validateSelection({ clips: { 'shared/wind_loop': { selected: 'assets/audio/raw/b.mp3', override: null } } }, manifest);
  assert.ok(problems.some((p) => p.includes('shared/wind_loop: picked file is not in the manifest')));
  assert.ok(problems.some((p) => p.includes('g63/engine_idle: no pick')));
});
