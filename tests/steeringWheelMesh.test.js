import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Vector3 } from 'three';
import { createSteeringWheel, WHEEL_SHAPE } from '../src/car/steeringWheelMesh.js';

test('built steering wheel sits at its hub position and spins about the car Z axis', () => {
  const wheel = createSteeringWheel([0.36, 0.86, 0.42]);
  assert.ok(wheel.position.equals(new Vector3(0.36, 0.86, 0.42)));
  const rim = wheel.getObjectByName('steering-wheel-rim');
  assert.equal(rim.geometry.parameters.radius, WHEEL_SHAPE.rimRadiusMetres);
  // The rim lies in the X-Y plane: its normal is the Z axis.
  const normal = new Vector3(0, 0, 1);
  assert.ok(normal.clone().applyQuaternion(rim.quaternion).equals(normal));
  assert.equal(wheel.getObjectByName('steering-wheel-spoke') !== undefined, true);
  assert.ok(wheel instanceof Group);
});

test('built steering wheel rim top stays under the eye height used by the Porsche cockpit', () => {
  const wheel = createSteeringWheel([0.36, 0.86, 0.42]);
  const top = wheel.position.y + WHEEL_SHAPE.rimRadiusMetres + WHEEL_SHAPE.rimTubeMetres;
  assert.ok(top < 1.1);
});
