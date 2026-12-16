import { Box3, BufferGeometry, Group, Mesh, Vector3 } from 'three';

// Both exports combine some steering wheel details with the dashboard.
// Split whole connected islands in the original GLB coordinates so the column
// and stalks stay still and no triangles are cut along the rim.
function separateWheel(interior, region) {
  const geometry = interior.geometry;
  const positions = geometry.attributes.position;
  const indices = geometry.index.array;
  const parent = Uint32Array.from({ length: positions.count }, (_, i) => i);
  function find(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < indices.length; i += 3) {
    const root = find(indices[i]);
    parent[find(indices[i + 1])] = root;
    parent[find(indices[i + 2])] = root;
  }
  const bounds = new Map();
  const v = new Vector3();
  for (let i = 0; i < positions.count; i++) {
    const key = find(i);
    if (!bounds.has(key)) bounds.set(key, new Box3());
    bounds.get(key).expandByPoint(v.fromBufferAttribute(positions, i).applyMatrix4(interior.matrix));
  }
  const wheel = [], cabin = [];
  for (let i = 0; i < indices.length; i += 3) {
    const bucket = region.containsBox(bounds.get(find(indices[i]))) ? wheel : cabin;
    bucket.push(indices[i], indices[i + 1], indices[i + 2]);
  }
  // Only the triangle lists differ. Share the immutable vertex buffers.
  function subset(index) {
    const result = new BufferGeometry().setIndex(index);
    for (const [key, attribute] of Object.entries(geometry.attributes)) result.setAttribute(key, attribute);
    return result;
  }
  const rim = new Mesh(subset(wheel), interior.material);
  rim.applyMatrix4(interior.matrix);
  interior.geometry = subset(cabin);
  interior.parent.add(rim);
  return rim;
}

export function bindSteeringWheel(id, root, model, com) {
  root.updateMatrixWorld(true);
  const pivot = new Group();
  pivot.name = 'steering-wheel';
  root.add(pivot);
  if (id === 'porsche') {
    const interior = model.children.find(part => part.name.includes('Kit1_Interior_Geo'));
    if (!interior) return null;
    pivot.position.set(0.34, 0.79 - com, 0.22);
    const region = new Box3(new Vector3(0.145, 0.575, 0.12), new Vector3(0.535, 0.975, 0.318));
    pivot.attach(separateWheel(interior, region));
    const badge = model.children.find(part => part.name.startsWith('Badge_Geo_lodA_'));
    if (badge) pivot.attach(separateWheel(badge, region));
  } else {
    const rim = model.getObjectByName('Object_455');
    if (!rim) return null;
    new Box3().setFromObject(rim, true).getCenter(pivot.position);
    const region = new Box3(new Vector3(0.34, 1.51, 1.15), new Vector3(0.97, 2.07, 1.46));
    for (const number of [32, 37, 385, 405]) {
      const part = model.getObjectByName('Object_' + number);
      if (part) pivot.attach(separateWheel(part, region));
    }
    for (const number of [440, 445, 450, 455]) {
      const part = model.getObjectByName('Object_' + number);
      if (part) pivot.attach(part);
    }
  }
  return pivot;
}
