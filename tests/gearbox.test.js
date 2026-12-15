import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENGINE, GEAR_TOP_KMH, engineRpm, gearFor, revRpm } from '../src/car/gearbox.js';

test('gears step up at the handover speeds', () => {
  assert.equal(gearFor(0), 1);
  assert.equal(gearFor(59.9), 1);
  assert.equal(gearFor(60), 2);
  assert.equal(gearFor(104), 2);
  assert.equal(gearFor(250), 6);
  assert.equal(gearFor(400), 6);
  assert.equal(gearFor(-60), 2, 'reverse speed uses its magnitude');
});

test('engine speed stays between idle and redline in every gear', () => {
  for (let speed = 0; speed <= 320; speed += 0.5) {
    const rpm = engineRpm(speed, 1);
    assert.ok(rpm >= ENGINE.idleRpm - 1e-9 && rpm <= ENGINE.redlineRpm + 1e-9, `${speed} km/h gave ${rpm}`);
  }
});

test('engine speed rises with road speed within a gear', () => {
  assert.ok(engineRpm(30) > engineRpm(10));
  assert.ok(engineRpm(90) > engineRpm(70));
  assert.ok(engineRpm(GEAR_TOP_KMH[2] - 1) > engineRpm(GEAR_TOP_KMH[2] - 20));
});

test('a shift drops the engine back below the redline', () => {
  const beforeShift = engineRpm(GEAR_TOP_KMH[0] - 0.1);
  const afterShift = engineRpm(GEAR_TOP_KMH[0] + 0.1);
  assert.ok(beforeShift > afterShift);
  assert.ok(afterShift <= ENGINE.shiftRpm + 20, `after the shift the engine should sit near the shift point, got ${afterShift}`);
});

test('throttle revs the engine while stopped and idle stays at idle', () => {
  assert.equal(engineRpm(0, 0), ENGINE.idleRpm);
  assert.ok(engineRpm(0, 1) > engineRpm(0, 0));
});

test('revving in place climbs from idle towards the redline with the accelerator', () => {
  assert.equal(revRpm(0), ENGINE.idleRpm);
  assert.ok(revRpm(1) > engineRpm(0, 1), 'full throttle revs higher than creeping off the line');
  assert.ok(revRpm(1) < ENGINE.redlineRpm, 'stays under the redline');
  assert.ok(revRpm(0.5) > revRpm(0.25));
});
