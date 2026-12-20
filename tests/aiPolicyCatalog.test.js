import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { DEFAULT_POLICY_ID, POLICY_CATALOG, policyIdFrom, policyUrl } from '../src/ai/policyCatalog.js';
import { SEGMENT_START_CONFIG, segmentHudText, segmentStart } from '../src/ai/segmentStart.js';
import { TRAINING_SEGMENTS } from '../src/rl/trainingSegment.js';

test('the query string picks a catalog policy and falls back to the default for anything else', () => {
  assert.equal(policyIdFrom('?policy=e3b-combes'), 'e3b-combes');
  assert.equal(policyIdFrom('?policy=demo'), 'demo');
  assert.equal(policyIdFrom('?car=g63&policy=e3b-combes'), 'e3b-combes');
  assert.equal(policyIdFrom(''), DEFAULT_POLICY_ID);
  assert.equal(policyIdFrom('?policy=nope'), DEFAULT_POLICY_ID);
  assert.equal(policyIdFrom('?policy=__proto__'), DEFAULT_POLICY_ID);
});

test('every catalog policy file exists under public/, and the demo keeps its original file', () => {
  assert.equal(POLICY_CATALOG.demo.file, 'policy.onnx');
  for (const [id, entry] of Object.entries(POLICY_CATALOG)) {
    assert.ok(existsSync(new URL(`../public/${entry.file}`, import.meta.url)), `${id}: ${entry.file}`);
    assert.equal(policyUrl('/', id), `/${entry.file}`);
    if (entry.segment) assert.ok(entry.segment === SEGMENT_START_CONFIG.lapName || entry.segment in TRAINING_SEGMENTS, `${id} names an unknown segment`);
  }
  assert.throws(() => policyUrl('/', 'nope'), RangeError);
});

test('a segment start is the entrance of the segment at the configured speed, and the HUD names both ends', () => {
  const start = segmentStart('combes');
  assert.deepEqual(start, { name: 'combes', startS: TRAINING_SEGMENTS.combes.fromS, endS: TRAINING_SEGMENTS.combes.toS, speedMps: SEGMENT_START_CONFIG.speedMps });
  assert.equal(segmentStart(null).name, SEGMENT_START_CONFIG.fallbackSegment);
  assert.throws(() => segmentStart('nope'), RangeError);
  assert.equal(segmentHudText(2034.4, start), 's 2,034 m · segment ends 2,600 m');
  const lap = segmentStart('lap');
  assert.deepEqual([lap.startS, lap.speedMps], [0, 0]);
  assert.ok(lap.endS > 6000, `the lap is ${lap.endS} m`);
});
