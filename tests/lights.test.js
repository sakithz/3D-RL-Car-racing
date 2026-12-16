import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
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
  assert.ok(lights.group.children.every(child => !child.isMesh));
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

test('headlight spotlights follow the chassis and aim at the road ahead', () => {
  const { root, model } = buildModel('porsche');
  createCarLights('porsche', specs.porsche, coms.porsche, root, model);
  const beams = [];
  root.traverse((child) => { if (child.isSpotLight) beams.push(child); });
  assert.equal(beams.length, 2);
  for (const beam of beams) {
    assert.equal(beam.position.y, 0.695);
    assert.equal(beam.parent.position.y, -coms.porsche);
    assert.equal(beam.target.position.y, 0, 'the target is on the road');
    assert.ok(beam.target.position.z > beam.position.z + 15, 'the beam points forward');
  }
});

for (const id of ['porsche', 'g63']) {
  test(id + ' signals on the physical side selected by the driver during a direction change', () => {
    const { root, model } = buildModel(id);
    const lights = createCarLights(id, specs[id], coms[id], root, model);
    const rear = model.getObjectByName(id === 'g63' ? 'Object_335' : 'Window_Geo_lodA_RED_GLASS_0');
    const { groups, index, attributes } = rear.geometry;
    for (const steer of [-1, 1]) {
      lights.update({ steer, speed: 15, yawRate: steer * 0.25, brake: true }, 0.05);
      for (const group of groups) {
        // The Porsche strip shares vertices on the centreline. Check the triangle centre.
        const x = [0, 1, 2].reduce((sum, i) => sum + attributes.position.getX(index.getX(group.start + i)), 0) / 3;
        const expected = Math.sign(x) === -steer ? 0xff8a00 : 0xff0505;
        assert.equal(emissive(rear.material[group.materialIndex]), expected);
      }
    }
  });

  test(id + ' projector glare follows the car and is invisible behind it and in daylight', () => {
    const { root, model } = buildModel(id);
    const lights = createCarLights(id, specs[id], coms[id], root, model);
    root.rotation.y = Math.PI / 2;
    root.position.set(40, 0, 10);
    const halos = lights.group.children.filter(child => child.isSprite);
    const beams = lights.group.children.filter(child => child.isSpotLight);
    assert.equal(halos.length, 2);
    const front = new Vector3(50, 1, 10);
    lights.setHeadlights(true, front);
    assert.ok(halos.every(h => h.visible && h.material.opacity > 0.9 && h.material.depthTest));
    lights.setHeadlights(true, new Vector3(30, 1, 10));
    assert.ok(halos.every(h => !h.visible));
    assert.ok(beams.every(b => b.intensity > 0));
    lights.setHeadlights(false, front);
    assert.ok(halos.every(h => !h.visible));
    assert.ok(beams.every(b => b.intensity === 0));
  });
}
