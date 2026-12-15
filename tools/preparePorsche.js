// Converts the source Porsche 911 GT3 RS model into assets/cars/porsche.glb in the layout the game
// expects: metres, length along +z (front at +z), and one named mesh per wheel corner.
// Run: node tools/preparePorsche.js <source.glb> [out.glb]
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { flatten, joinPrimitives, prune } from '@gltf-transform/functions';
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';

// Real-world wheelbase of the 911 GT3 RS (992), in metres.
const WHEELBASE_METRES = 2.452;

const [source, out = 'assets/cars/porsche.glb'] = process.argv.slice(2);
if (!source) throw new Error('usage: node tools/preparePorsche.js <source.glb> [out.glb]');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(source);
await doc.transform(flatten(), prune());
const root = doc.getRoot();
const scene = root.listScenes()[0];

// Bake every mesh node's translation, rotation and scale into its own vertices, so the car is a
// set of plain meshes in one shared space. Mirrored nodes get their winding flipped.
function nodeMatrix(node) {
  const [x, y, z] = node.getTranslation();
  const [qx, qy, qz, qw] = node.getRotation();
  const [sx, sy, sz] = node.getScale();
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion(qx, qy, qz, qw), new Vector3(sx, sy, sz));
}

function bakePrimitive(prim, matrix, normals, flip) {
  const baked = prim.clone();
  const position = prim.getAttribute('POSITION');
  const values = position.getArray();
  const out = new Float32Array(values.length);
  const v = new Vector3();
  for (let i = 0; i < values.length; i += 3) {
    v.set(values[i], values[i + 1], values[i + 2]).applyMatrix4(matrix);
    out.set([v.x, v.y, v.z], i);
  }
  baked.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(out));
  const normal = prim.getAttribute('NORMAL');
  if (normal) {
    const values = normal.getArray();
    const outN = new Float32Array(values.length);
    for (let i = 0; i < values.length; i += 3) {
      v.set(values[i], values[i + 1], values[i + 2]).applyMatrix3(normals).normalize();
      outN.set([v.x, v.y, v.z], i);
    }
    baked.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(outN));
  }
  if (flip) {
    const index = prim.getIndices();
    const count = index ? index.getCount() : position.getCount();
    const indices = new Uint32Array(count);
    for (let i = 0; i < count; i++) indices[i] = index ? index.getScalar(i) : i;
    for (let t = 0; t + 2 < count; t += 3) {
      const swap = indices[t + 1];
      indices[t + 1] = indices[t + 2];
      indices[t + 2] = swap;
    }
    baked.setIndices(doc.createAccessor().setType('SCALAR').setArray(indices));
  }
  return baked;
}

for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const matrix = nodeMatrix(node);
  const normals = new Matrix3().getNormalMatrix(matrix);
  const flip = matrix.determinant() < 0;
  const primitives = mesh.listPrimitives().map((prim) => bakePrimitive(prim, matrix, normals, flip));
  const fresh = doc.createMesh(mesh.getName());
  for (const prim of primitives) fresh.addPrimitive(prim);
  node.setMesh(fresh);
  node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
}
await doc.transform(prune());

// Wheel pieces: each piece belongs to the corner its centre sits in. A corner's centre is the mean
// of its pieces, and the wheelbase and track come from those corner centres.
const wheelNodes = root.listNodes().filter((n) => n.getMesh() && /wheel/i.test(n.getName()));
const pieces = wheelNodes.map((node) => {
  const { min, max } = getBounds(node);
  return { node, centre: min.map((v, i) => (v + max[i]) / 2) };
});
// The light meshes in this model are the rear lamps, so the nose is the opposite end to their mean x.
const lightXs = root
  .listNodes()
  .filter((n) => n.getMesh() && /light/i.test(n.getName()))
  .map((n) => getBounds(n))
  .map((b) => (b.min[0] + b.max[0]) / 2);
const frontSign = -(Math.sign(lightXs.reduce((a, b) => a + b, 0) / lightXs.length) || 1);

// The length runs along source x (the lights mark the nose), the track along source z.
const corners = { FL: [], FR: [], RL: [], RR: [] };
for (const piece of pieces) {
  const [cx, , cz] = piece.centre;
  const end = Math.sign(cx) === frontSign ? "F" : "R";
  // After the 90 degree turn below, source +z lands on the car's right (-x), so +z is the right side.
  const side = Math.sign(cz) > 0 ? "R" : "L";
  corners[end + side].push(piece);
}
const cornerCentre = (corner) => {
  const list = corners[corner];
  if (!list.length) throw new Error("no wheel pieces for " + corner);
  return [0, 1, 2].map((i) => list.reduce((sum, p) => sum + p.centre[i], 0) / list.length);
};
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const frontCorners = ["FL", "FR"].map(cornerCentre);
const rearCorners = ["RL", "RR"].map(cornerCentre);
const sourceWheelbase = Math.abs(mean(frontCorners.map((c) => c[0])) - mean(rearCorners.map((c) => c[0])));
const metresPerUnit = WHEELBASE_METRES / sourceWheelbase;

for (const [corner, list] of Object.entries(corners)) {
  const nodes = list.map((p) => p.node);
  const byMaterial = new Map();
  for (const node of nodes) {
    for (const prim of node.getMesh().listPrimitives()) {
      const key = prim.getMaterial();
      byMaterial.set(key, [...(byMaterial.get(key) ?? []), prim]);
    }
  }
  const mesh = doc.createMesh("Wheel_" + corner);
  for (const group of byMaterial.values()) mesh.addPrimitive(joinPrimitives(group));
  const wheel = doc.createNode("Wheel_" + corner).setMesh(mesh);
  scene.addChild(wheel);
  for (const node of nodes) node.getParentNode()?.removeChild(node);
}
await doc.transform(prune());

// Put the car in one group at the right orientation and scale: front at +z, metres.
const turn = frontSign > 0 ? -Math.PI / 2 : Math.PI / 2;
const car = doc.createNode('Porsche911GT3RS')
  .setRotation([0, Math.sin(turn / 2), 0, Math.cos(turn / 2)])
  .setScale([metresPerUnit, metresPerUnit, metresPerUnit]);
for (const child of scene.listChildren()) {
  scene.removeChild(child);
  car.addChild(child);
}
scene.addChild(car);

// Window glass is see-through: blended, with the source tint kept but at a low opacity.
const WINDOW_OPACITY = 0.3;
for (const material of doc.getRoot().listMaterials()) {
  if (!/Window/.test(material.getName())) continue;
  const [r, g, b] = material.getBaseColorFactor();
  material.setAlphaMode("BLEND").setBaseColorFactor([r, g, b, WINDOW_OPACITY]);
}
await doc.transform(prune());
await io.write(out, doc);
console.log(JSON.stringify({ out, metresPerUnit: +metresPerUnit.toFixed(5), frontSign, sourceWheelbase: +sourceWheelbase.toFixed(5) }));
