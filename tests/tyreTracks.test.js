import test from 'node:test';
import assert from 'node:assert/strict';
import { createTyreTracks } from '../src/car/tyreTracks.js';

test('tyre trails follow individual loose-ground contacts without bridging resets or air', () => {
  const tracks = createTyreTracks(3);
  let z = 0;
  const car = {
    surfaces: ['grass', 'gravel', null, 'asphalt'],
    controller: {
      wheelContactNormal: () => ({ x: 0, y: 1, z: 0 }),
      wheelContactPoint: x => ({ x, y: 0, z }),
    },
    spec: { wheels: Array(4).fill({ width: 0.3 }) },
  };
  const geometry = tracks.mesh.geometry;
  tracks.update(car);
  z++;
  tracks.update(car);
  assert.equal(geometry.drawRange.count, 12);
  assert.notEqual(geometry.attributes.color.getX(0), geometry.attributes.color.getX(6));
  tracks.disconnect();
  z++;
  tracks.update(car);
  assert.equal(geometry.drawRange.count, 12);
  car.surfaces = [null, 'asphalt', 'grass', 'asphalt'];
  z++;
  tracks.update(car);
  assert.equal(geometry.drawRange.count, 12);
  for (let i = 0; i < 10; i++) { z++; tracks.update(car); }
  assert.equal(geometry.drawRange.count, 18);
});
