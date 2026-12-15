import test from 'node:test';
import assert from 'node:assert/strict';
import { createWaterTracks } from '../src/ui/waterTracks.js';

function setup() {
  const tracks = createWaterTracks();
  const car = {
    body: { linvel: () => ({ x: 0, z: 28 }) },
    surfaces: ['asphalt'],
    spec: { wheels: [{ width: 0.32 }] },
    controller: {
      wheelIsInContact: () => true,
      wheelContactPoint: () => ({ x: 0, z: car.z }),
    },
  };
  const sample = z => {
    car.z = z;
    tracks.sample(car);
  };
  const update = (dt, rain = 1, x = 0) => tracks.update(dt, { x, z: 0 }, rain);
  function read(x, channel = 0) {
    const { data, width } = tracks.texture.image;
    const column = Math.floor((x - tracks.origin.x) * width / tracks.extent);
    const row = Math.floor(-tracks.origin.y * width / tracks.extent);
    return data[2 * (row * width + column) + channel];
  }
  return { tracks, car, sample, update, read };
}

test('tyre displaces water to both sides, the ridge spreads and rain refills the track', () => {
  const { sample, update, read } = setup();
  sample(-1);
  sample(1);
  update(0);
  assert.equal(read(0), 255);
  assert.equal(read(0.5), 0);
  assert.ok(read(-0.2, 1) > 100 && read(0.2, 1) > 100);
  update(0.25, 1, 4);
  assert.ok(read(0.5, 1) > read(0.2, 1));
  assert.ok(read(0) > 0 && read(0) < 255);
  update(1.8);
  assert.equal(read(0), 0);
  assert.equal(read(0.5, 1), 0);
});

test('no trails across contact loss, resets, stationary wheels or dry transitions', () => {
  const { tracks, car, sample, update, read } = setup();
  sample(-1);
  car.surfaces[0] = null;
  sample(0);
  car.surfaces[0] = 'asphalt';
  sample(1);
  sample(1);
  update(0.1);
  assert.ok(tracks.texture.image.data.every(n => !n));
  sample(-1);
  update(0.1);
  assert.ok(read(0) > 0);
  update(0.1, 0);
  assert.equal(read(0), 0);
  sample(-1);
  tracks.clear();
  sample(1);
  update(0.1);
  assert.equal(read(0), 0);
});
