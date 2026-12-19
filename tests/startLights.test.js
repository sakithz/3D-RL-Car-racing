import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { START_LIGHT_COUNT, createStartSequence } from '../src/track/startSequence.js';
import { createStartLightGantry } from '../src/track/startLights.js';

test('start lights come on one by one, hold red, then turn green and release the car', () => {
  const sequence = createStartSequence({ lights: 5, redInterval: 0.5, holdRed: 1, greenHold: 2 });
  assert.deepEqual(sequence.state, { phase: 'red', lit: 1, locked: true });

  sequence.update(0.5);
  assert.deepEqual(sequence.state, { phase: 'red', lit: 2, locked: true });
  sequence.update(0.5);
  assert.equal(sequence.state.lit, 3);
  sequence.update(1.0);
  assert.deepEqual(sequence.state, { phase: 'red', lit: 5, locked: true });

  // All five red lights hold for a second before the green.
  sequence.update(0.9);
  assert.deepEqual(sequence.state, { phase: 'red', lit: 5, locked: true });
  sequence.update(0.1);
  assert.deepEqual(sequence.state, { phase: 'green', lit: 5, locked: false });

  sequence.update(1.9);
  assert.equal(sequence.state.phase, 'green');
  sequence.update(0.1);
  assert.deepEqual(sequence.state, { phase: 'done', lit: 0, locked: false });
});

test('start gantry has five lamps that light red, green and off', () => {
  const scene = new Group();
  const gantry = createStartLightGantry(scene, { position: [10, 2, -5], yaw: 0.4 });
  assert.equal(gantry.lamps.length, START_LIGHT_COUNT);
  assert.equal(scene.children.includes(gantry.group), true);
  assert.deepEqual(gantry.group.position.toArray(), [10, 2, -5]);

  gantry.update({ phase: 'red', lit: 2 });
  const red = gantry.lamps.map((lamp) => lamp.material.emissiveIntensity > 0);
  assert.deepEqual(red, [true, true, false, false, false]);
  assert.equal(gantry.lamps[0].light.intensity > 0, true);
  assert.equal(gantry.lamps[2].light.intensity, 0);
  assert.ok(gantry.lamps[0].light.color.r > gantry.lamps[0].light.color.g);

  gantry.update({ phase: 'green', lit: 5 });
  const green = gantry.lamps.every((lamp) => lamp.material.emissiveIntensity > 0);
  assert.equal(green, true);
  assert.ok(gantry.lamps[0].light.color.g > gantry.lamps[0].light.color.r);

  gantry.update({ phase: 'done', lit: 0 });
  assert.equal(gantry.lamps.every((lamp) => lamp.light.intensity === 0), true);
  assert.equal(gantry.lamps.every((lamp) => lamp.material.emissiveIntensity === 0), true);
});

test('start gantry has always-on cyan and magenta accent lights on the posts', () => {
  const scene = new Group();
  const gantry = createStartLightGantry(scene, { position: [0, 0, 0], yaw: 0 });
  assert.equal(gantry.accents.length, 2);

  const [left, right] = gantry.accents;
  assert.equal(left.light.intensity > 0, true);
  assert.ok(left.light.color.b > left.light.color.r);
  assert.equal(right.light.intensity > 0, true);
  assert.ok(right.light.color.r > right.light.color.g);
  assert.equal(left.material.emissiveIntensity > 0, true);
  assert.equal(right.material.emissiveIntensity > 0, true);

  // Countdown state does not turn the accent lights off.
  gantry.update({ phase: 'red', lit: 5 });
  gantry.update({ phase: 'done', lit: 0 });
  assert.equal(gantry.accents.every((accent) => accent.light.intensity > 0), true);
});

test('finishing the sequence turns the lights off and releases the car at once, and never rewinds it', () => {
  const sequence = createStartSequence({ lights: 5, redInterval: 0.5, holdRed: 1, greenHold: 2 });
  sequence.update(0.5);
  assert.deepEqual(sequence.finish(), { phase: 'done', lit: 0, locked: false });
  assert.deepEqual(sequence.state, { phase: 'done', lit: 0, locked: false });
  const late = createStartSequence({ lights: 5, redInterval: 0.5, holdRed: 1, greenHold: 2 });
  late.update(100);
  assert.equal(late.finish().phase, 'done');
});
