import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EPISODE_FORMAT,
  createEpisodeRecorder,
  parseEpisode,
  serializeEpisode,
} from '../src/debug/episodeReplay.js';

test('recorder stores start options and a copy of every decision action', () => {
  const startOptions = { startS: 120, lateralOffset: -1.5, headingOffset: 0.05, speed: 20 };
  const recorder = createEpisodeRecorder({ startOptions, car: 'g63', decisionTicks: 4 });
  const action = [0.5, 0.75];
  recorder.record(action);
  action[0] = 999;
  recorder.record([-1, 0.2]);
  assert.equal(recorder.decisionCount, 2);
  const episode = recorder.toJSON();
  assert.deepEqual(episode, {
    version: 1,
    car: 'g63',
    decisionTicks: 4,
    startOptions,
    actions: [[0.5, 0.75], [-1, 0.2]],
  });
  assert.deepEqual(parseEpisode(recorder.toJSONString()), episode);
});

test('recorder clips actions to the contract range and rejects malformed actions', () => {
  const recorder = createEpisodeRecorder();
  recorder.record([2, -3]);
  assert.deepEqual(recorder.toJSON().actions, [[1, -1]]);
  assert.throws(() => recorder.record([0]), TypeError);
  assert.throws(() => recorder.record([0, Number.NaN]), TypeError);
  assert.throws(() => createEpisodeRecorder({ car: 'unknown' }), RangeError);
  assert.throws(() => createEpisodeRecorder({ decisionTicks: 0 }), RangeError);
});

test('parseEpisode fills default start options and metadata', () => {
  const parsed = parseEpisode({ version: 1, actions: [[0, 1]] });
  assert.equal(parsed.car, EPISODE_FORMAT.defaultCar);
  assert.equal(parsed.decisionTicks, EPISODE_FORMAT.decisionTicks);
  assert.deepEqual(parsed.startOptions, { startS: 0, lateralOffset: 0, headingOffset: 0, speed: 0 });
  assert.deepEqual(parsed.actions, [[0, 1]]);
  assert.match(serializeEpisode(parsed), /\n  "actions": \[/);
});

test('parseEpisode rejects bad JSON, versions, cars, options and actions', () => {
  assert.throws(() => parseEpisode('{'), SyntaxError);
  assert.throws(() => parseEpisode('[]'), TypeError);
  assert.throws(() => parseEpisode({ version: 2, actions: [] }), RangeError);
  assert.throws(() => parseEpisode({ version: 1, car: 'truck', actions: [] }), RangeError);
  assert.throws(() => parseEpisode({ version: 1, decisionTicks: 1.5, actions: [] }), RangeError);
  assert.throws(() => parseEpisode({ version: 1, actions: {} }), TypeError);
  assert.throws(() => parseEpisode({ version: 1, actions: [[0]] }), TypeError);
  assert.throws(() => parseEpisode({ version: 1, actions: [[0, 1.5]] }), RangeError);
  assert.throws(() => parseEpisode({ version: 1, actions: [[0, '1']] }), TypeError);
  assert.throws(() => parseEpisode({ version: 1, startOptions: { speed: 'fast' }, actions: [] }), TypeError);
  assert.throws(() => parseEpisode({ version: 1, startOptions: null, actions: [] }), TypeError);
});
