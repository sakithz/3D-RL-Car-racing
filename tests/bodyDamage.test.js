import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { createBodyDamage } from '../src/car/bodyDamage.js';

function makeCar() {
  const model = new Group();
  const panel = new Mesh(new BoxGeometry(4, 1, 1, 8, 4, 4), new MeshStandardMaterial());
  panel.name = 'door';
  model.add(panel);
  model.updateMatrixWorld(true);
  return { model, panel };
}

const hit = { point: new Vector3(1.9, 0, 0), outward: new Vector3(1, 0, 0), amount: 40 };

test('a dent moves vertices near the impact and leaves the far side alone', () => {
  const { model, panel } = makeCar();
  const before = panel.geometry.attributes.position.array.slice();
  const damage = createBodyDamage(model, new Map());
  damage.dent(hit);
  while (damage.flush());
  const after = panel.geometry.attributes.position.array;
  assert.ok(after.some((v, i) => v !== before[i]), 'something moved');
  // Vertices on the far side of the box (x < -0.5) are out of the dent's reach.
  for (let i = 0; i < after.length; i += 3) if (before[i] < -0.5) assert.equal(after[i], before[i]);
});

test('repeated hits cannot push a vertex further than the displacement cap', () => {
  const { model, panel } = makeCar();
  const damage = createBodyDamage(model, new Map());
  const rest = panel.geometry.attributes.position.array.slice();
  for (let i = 0; i < 50; i++) damage.dent({ ...hit, amount: 90 });
  while (damage.flush());
  const now = panel.geometry.attributes.position.array;
  for (let i = 0; i < now.length; i += 3) {
    const d = Math.hypot(now[i] - rest[i], now[i + 1] - rest[i + 1], now[i + 2] - rest[i + 2]);
    assert.ok(d <= 0.55 + 1e-6, `displacement ${d}`);
  }
});

test('repair puts the panel back to its rest shape', () => {
  const { model, panel } = makeCar();
  const damage = createBodyDamage(model, new Map());
  const rest = panel.geometry.attributes.position.array.slice();
  damage.dent(hit);
  damage.repair();
  const now = panel.geometry.attributes.position.array;
  for (let i = 0; i < now.length; i++) assert.ok(Math.abs(now[i] - rest[i]) < 1e-5);
});

test('an undamaged view keeps the original geometry and material, so lights are untouched', () => {
  const { model, panel } = makeCar();
  const geometry = panel.geometry;
  const material = panel.material;
  createBodyDamage(model, new Map());
  assert.equal(panel.geometry, geometry);
  assert.equal(panel.material, material);
});

test('an impact reuses the active shader and skips untouched geometry inside broad bounds', () => {
  const { model, panel } = makeCar();
  panel.geometry.computeBoundingBox();
  panel.geometry.boundingBox.expandByScalar(2);
  const paint = panel.material;
  const panels = new Map();
  const damage = createBodyDamage(model, panels);
  damage.dent({ ...hit, point: new Vector3(0, 2, 0), amount: 0.01 });
  while (damage.flush());
  assert.equal(panels.size, 0);
  damage.dent(hit);
  while (damage.flush());
  assert.equal(panel.material, paint);
  assert.ok(panels.has('door'));
});
