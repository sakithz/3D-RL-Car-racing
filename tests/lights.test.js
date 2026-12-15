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
const coms = { porsche: 0.42, g63: 0.64 };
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
  if (id === 'porsche') {
    addPart(model, 'Window_Geo_lodA_RED_GLASS_0', [
      [-0.387, -2.018, 0.774, 0.388],
      [0.387, -2.018, 0.774, 0.388],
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
  const { root, model } = buildModel('porsche');
  const lights = createCarLights('porsche', specs.porsche, coms.porsche, root, model);
  assert.equal(lights.group.children.filter((child) => child.isSpotLight).length, 2);
  const cones = lights.group.children.filter((child) => child.name === 'headlight-cone');
  assert.equal(cones.length, 2);
  assert.ok(cones.every((cone) => cone.isMesh));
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

test('porsche lights its rear glass strip for brakes and indicators', () => {
  const { root, model } = buildModel('porsche');
  const lights = createCarLights('porsche', specs.porsche, coms.porsche, root, model);
  const [left, right] = model.getObjectByName('Window_Geo_lodA_RED_GLASS_0').material;

  lights.update({ brake: true }, 1 / 60);
  assert.equal(emissive(left), 0xff0505);
  assert.equal(emissive(right), 0xff0505);

  lights.update({ speed: 10, yawRate: -0.2 }, 0.05);
  assert.equal(emissive(left), 0x240000);
  assert.equal(emissive(right), 0xff8a00);
});

test('headlight spotlights sit in the model with the body and aim at the road ahead', () => {
  const { root, model } = buildModel('porsche');
  createCarLights('porsche', specs.porsche, coms.porsche, root, model);
  const beams = [];
  model.traverse((child) => { if (child.isSpotLight) beams.push(child); });
  assert.equal(beams.length, 2);
  for (const beam of beams) {
    assert.equal(beam.position.y, 0.55);
    assert.equal(beam.target.position.y, 0, 'the target is on the road');
    assert.ok(beam.target.position.z > beam.position.z + 15, 'the beam points forward');
  }
});
