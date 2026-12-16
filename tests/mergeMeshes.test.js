import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { mergeStaticMeshes } from '../src/car/mergeMeshes.js';

// All boxes sit at the origin so they land in the same spatial cell.
function makeScene(names, material = new MeshStandardMaterial()) {
  const scene = new Group();
  const meshes = names.map((name) => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), material);
    mesh.name = name;
    scene.add(mesh);
    return mesh;
  });
  return { scene, meshes };
}

const meshesIn = (scene) => {
  const found = [];
  scene.traverse((node) => node.isMesh && found.push(node));
  return found;
};

test('opaque meshes sharing a material merge into one mesh with the same index count', () => {
  const { scene, meshes } = makeScene(['a', 'b', 'c']);
  const before = meshes.reduce((sum, m) => sum + m.geometry.index.count, 0);
  mergeStaticMeshes(scene);
  const after = meshesIn(scene);
  assert.equal(after.length, 1);
  assert.equal(after[0].geometry.index.count, before);
});

test('a mesh named in the keep set stays in the scene as the same object', () => {
  const { scene, meshes } = makeScene(['Wheel_FL', 'b', 'c']);
  mergeStaticMeshes(scene, new Set(['Wheel_FL']));
  assert.equal(scene.getObjectByName('Wheel_FL'), meshes[0]);
  assert.equal(meshesIn(scene).includes(meshes[0]), true);
});

test('transparent meshes are not merged', () => {
  const glass = new MeshStandardMaterial({ transparent: true, opacity: 0.5 });
  const { scene, meshes } = makeScene(['g1', 'g2'], glass);
  mergeStaticMeshes(scene);
  const after = meshesIn(scene);
  assert.equal(after.length, 2);
  assert.deepEqual(after, meshes);
});
