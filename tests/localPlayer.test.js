import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextIndex } from '../src/ui/localPlayer.js';

test('next and previous step through the list and wrap at both ends', () => {
  assert.equal(nextIndex(0, 3, 1), 1);
  assert.equal(nextIndex(2, 3, 1), 0, 'next wraps to the first track');
  assert.equal(nextIndex(0, 3, -1), 2, 'previous wraps to the last track');
  assert.equal(nextIndex(1, 3, -1), 0);
});

test('an empty playlist has no index to move to', () => {
  assert.equal(nextIndex(0, 0, 1), -1);
});
