import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, Texture } from 'three';
import { prepareScenery } from '../src/track/scenery.js';

test('sloped banks use world coordinates and tree cards write depth', () => {
  const track = new Group();
  function add(name) {
    const material = new MeshStandardMaterial({ name, map: new Texture(), transparent: true, depthWrite: false });
    const mesh = new Mesh(new PlaneGeometry(10, 10), material);
    track.add(mesh);
    return mesh;
  }
  const trees = add('Meshespinewallfbxpinewall1111Mtl');
  const grass = add('Meshesgrassxgrass0171Mtl');
  const bank = add('Meshesrdgrassrdgrass0201Mtl');
  bank.rotation.x = -Math.PI / 3;
  bank.position.x = 15;
  prepareScenery(track);
  assert.equal(bank.material.map, grass.material.map);
  const uv = bank.geometry.attributes.uv;
  assert.equal(uv.getX(0), 1);
  assert.ok(Math.abs(uv.getY(0) + Math.sqrt(3) / 4) < 1e-6);
  assert.ok(trees.material.depthWrite && trees.material.alphaTest > 0 && !trees.material.transparent);
});
