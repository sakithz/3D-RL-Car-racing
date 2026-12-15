import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
} from 'three';
import { createCarLights } from '../src/car/lights.js';

const specs = JSON.parse(await readFile('assets/processed/car-measurements.json', 'utf8'));
const coms = { r34: 0.42, g63: 0.64 };
const emissive = (material) => material.emissive.getHex();
const colour = (material) => material.color.getHex();

function lampGeometry(rectangles) {
  const positions = [];
  for (const [x, z, width, depth] of rectangles) {
    const x0 = x - width / 2;
    const x1 = x + width / 2;
    const z0 = z - depth / 2;
    const z1 = z + depth / 2;
    positions.push(x0, 0, z0, x1, 0, z0, x1, 0, z1);
    positions.push(x0, 0, z0, x1, 0, z1, x0, 0, z1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return geometry;
}

function addPart(model, name, rectangles) {
  const part = new Mesh(
    lampGeometry(rectangles),
    new MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 }),
  );
  part.name = name;
  model.add(part);
  return part;
}

function buildModel(id) {
  const root = new Group();
  const model = new Group();
  root.add(model);
  if (id === 'r34') {
    addPart(model, 'Object_36', [
      [0.656, -2.153, 0.196, 0.072],
      [0.462, -2.204, 0.148, 0.038],
      [-0.462, -2.204, 0.148, 0.038],
      [-0.656, -2.153, 0.196, 0.072],
    ]);
    addPart(model, 'Object_51', [
      [0.574, 2.03, 0.392, 0.296],
      [-0.574, 2.03, 0.392, 0.296],
      [0.656, -2.153, 0.196, 0.072],
      [-0.656, -2.153, 0.196, 0.072],
    ]);
    addPart(model, 'Object_38', [
      [0.628, 2.119, 0.102, 0.045],
      [-0.628, 2.119, 0.102, 0.045],
    ]);
  } else {
    addPart(model, 'Object_335', [
      [0.747, -2.176, 0.224, 0.042],
      [-0.733, -2.176, 0.224, 0.042],
    ]);
    addPart(model, 'Object_345', [
      [0.655, 2.102, 0.212, 0.078],
      [-0.639, 2.102, 0.212, 0.078],
    ]);
  }
  return { root, model };
}

test('headlight beams are separate from the modelled lamp lenses', () => {
  const { root, model } = buildModel('r34');
  const lights = createCarLights('r34', specs.r34, coms.r34, root, model);
  assert.equal(lights.group.children.filter((child) => child.isSpotLight).length, 2);
  assert.ok(lights.group.children.every((child) => !child.isMesh));
});

test('r34 uses its real tail lenses, brake lenses and front amber lenses', () => {
  const { root, model } = buildModel('r34');
  const lights = createCarLights('r34', specs.r34, coms.r34, root, model);
  const brake = model.getObjectByName('Object_36');
  const [outer, innerLeft, innerRight] = brake.material;
  const front = model.getObjectByName('Object_38');
  const [frontLeft, frontRight] = front.material;
  const headlights = model.getObjectByName('Object_51');
  const [headlight] = headlights.material;

  assert.equal(brake.material.length, 3);
  assert.equal(colour(outer), 0x920000);
  assert.equal(emissive(headlight), 0xffe9b8);
  assert.ok(headlight.emissiveIntensity > 1);

  lights.update({ brake: true }, 1 / 60);
  assert.equal(colour(outer), 0xff2a2a);
  assert.equal(emissive(outer), 0xff0505);
  assert.equal(emissive(innerLeft), 0xff0505);
  assert.equal(emissive(innerRight), 0xff0505);

  lights.update({ speed: 10, yawRate: 0.2 }, 0.05);
  assert.equal(emissive(innerLeft), 0xff8a00);
  assert.equal(emissive(innerRight), 0x240000);
  assert.equal(emissive(frontLeft), 0xff8a00);
  assert.equal(emissive(frontRight), 0);

  lights.update({ speed: 10, yawRate: -0.2 }, 0.05);
  assert.equal(emissive(innerLeft), 0x240000);
  assert.equal(emissive(innerRight), 0xff8a00);
  assert.equal(emissive(frontLeft), 0);
  assert.equal(emissive(frontRight), 0xff8a00);
});

test('g63 lights its real rear lamp strips and headlamp lenses', () => {
  const { root, model } = buildModel('g63');
  const lights = createCarLights('g63', specs.g63, coms.g63, root, model);
  const brake = model.getObjectByName('Object_335');
  const [left, right] = brake.material;
  const headlight = model.getObjectByName('Object_345').material;

  assert.equal(colour(left), 0x920000);
  assert.equal(emissive(headlight), 0xffe9b8);

  lights.update({ brake: true }, 1 / 60);
  assert.equal(emissive(left), 0xff0505);
  assert.equal(emissive(right), 0xff0505);

  lights.update({ speed: 10, yawRate: -0.2 }, 0.05);
  assert.equal(emissive(left), 0x240000);
  assert.equal(emissive(right), 0xff8a00);

  lights.update({ speed: 10, yawRate: 0.2 }, 0.05);
  assert.equal(emissive(left), 0xff8a00);
  assert.equal(emissive(right), 0x240000);
});
