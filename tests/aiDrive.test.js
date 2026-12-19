import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createDriveClock } from '../src/ai/driveClock.js';
import { createLapHistory, LAP_REFERENCES } from '../src/ui/lapHistory.js';
import { formatReferenceTime } from '../src/ui/lapChart.js';
import { createLapTracker, createCheckpoints } from '../src/track/checkpoints.js';
import { createLapSource } from '../src/rl/progress.js';
import { pointAt, lapLength } from '../src/track/centreline.js';

function simulation() {
  const inputs = [];
  const observations = [];
  const clock = createDriveClock({
    sample: () => ({ state: { localVelocity: { forward: 0 } }, progress: { s: 0 } }),
    tick: input => inputs.push(input),
    onError: assert.fail,
  });
  clock.setPolicy({ async predict(obs) {
    observations.push(obs);
    return [1, 0.5];
  } });
  return { clock, inputs, observations };
}

for (const fps of [5, 24, 60, 144]) {
  test(`AI at ${fps} fps makes 15 decisions and holds each for four ticks`, async () => {
    const { clock, inputs, observations } = simulation();
    for (let i = 0; i < fps; i++) await clock.advance(1 / fps, false);
    assert.equal(inputs.length, 60);
    assert.equal(observations.length, 15);
    assert.deepEqual(observations[0].slice(4, 6), [0, 0]);
    assert.deepEqual(observations[1].slice(4, 6), [1, 0.5]);
    assert.equal(inputs[0].steering, 0.25);
    assert.equal(inputs[4].steering, 0.5);
    for (let i = 0; i < inputs.length; i++) assert.equal(inputs[i], inputs[i - i % 4]);
  });
}

test('red lights lock out inference and recovery releases throttle and resets steering history', async () => {
  const { clock, inputs, observations } = simulation();
  await clock.advance(1, true);
  assert.equal(observations.length, 0);
  await clock.advance(5 / 60, false);
  clock.recover();
  await clock.advance(2 / 60, false);
  assert.equal(inputs.at(-2).throttle, 0);
  assert.equal(inputs.at(-1).steering, 0.25);
  assert.deepEqual(observations.at(-1).slice(4, 6), [0, 0]);
});

test('takeover discards a pending AI action', async () => {
  const { clock, inputs } = simulation();
  const pending = clock.advance(1 / 60, false);
  clock.setPolicy(null);
  await pending;
  assert.deepEqual(inputs, [null]);
});

test('ordered gates count a full Spa lap from the shared projection, including the grid straight', () => {
  const track = { length: lapLength };
  const checkpoints = createCheckpoints(track, 16, () => ({ position: [], tangent: [] }));
  const tracker = createLapTracker(track, checkpoints);
  const progress = createLapSource();
  progress.reset(0);
  const dt = 1 / 60;
  const stepM = 1;
  let gates = 0;
  for (let s = stepM; s <= Math.ceil(lapLength); s += stepM) {
    progress.getProgress({ ...pointAt(s), speed: stepM / dt, dt });
    const row = tracker.update({ time: s * dt, progressInfo: progress.info });
    gates += row.passed.filter(event => event.type === 'checkpoint').length;
    if (s === 100) assert.ok(Math.abs(row.progress - s) < 0.01);
  }
  assert.equal(gates, checkpoints.length);
  assert.deepEqual(tracker.laps, [{ lap: 1, time: Math.ceil(lapLength) * dt }]);
});

test('lap history reloads driver attribution and keeps player laps only', () => {
  let value;
  const storage = () => ({ getItem: () => value, setItem: (_, data) => { value = data; } });
  const history = createLapHistory(storage);
  history.driving(false);
  history.finish(390);
  history.driving(true);
  history.finish(420);
  history.driving(true);
  history.driving(false);
  history.finish(410);
  assert.deepEqual(createLapHistory(storage).laps, [
    { driver: 'Human', seconds: 390 }, { driver: 'AI', seconds: 420 },
    { driver: 'Human + AI', seconds: 410 },
  ]);
});

test('unavailable, corrupt or full storage preserves in-memory timing', () => {
  for (const storage of [
    () => { throw new Error('blocked'); },
    () => ({ getItem: () => '{', setItem: () => { throw new Error('full'); } }),
    () => ({ getItem: () => '[null,{"seconds":-1,"driver":"AI"}]' }),
  ]) {
    const history = createLapHistory(storage);
    history.driving(true);
    history.finish(400);
    assert.deepEqual(history.laps, [{ driver: 'AI', seconds: 400 }]);
  }
});

test('inference failure returns control to the human without skipping physics', async () => {
  const ticks = [];
  const failure = new Error('bad model');
  let reported;
  const clock = createDriveClock({
    sample: () => ({ state: {}, progress: {} }),
    tick: input => ticks.push(input),
    onError: error => { reported = error; },
  });
  clock.setPolicy({ predict: async () => { throw failure; } });
  await clock.advance(2 / 60, false);
  assert.equal(reported, failure);
  assert.equal(clock.active, false);
  assert.deepEqual(ticks, [null, null]);
});

test('the generated lap reference JSON exists', () => {
  assert.equal(existsSync(new URL('../src/ui/lapReferences.json', import.meta.url)), true);
});

test('the chart has the speed-profile and 16 m/s reference laps, fastest first', () => {
  assert.deepEqual(LAP_REFERENCES.map(reference => reference.label), ['Speed-profile bot', 'Bot 16 m/s']);
  assert.deepEqual(LAP_REFERENCES.map(reference => reference.lamps), [false, true]);
  assert.equal(LAP_REFERENCES[1].speedMs, 16);
  assert.ok(LAP_REFERENCES[0].seconds < LAP_REFERENCES[1].seconds);
  assert.equal(
    `${LAP_REFERENCES[0].label} ${formatReferenceTime(LAP_REFERENCES[0].seconds)}`,
    'Speed-profile bot 2:49.9',
  );
});
