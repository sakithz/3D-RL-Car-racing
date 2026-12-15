import { Box3, Float32BufferAttribute, Matrix4, Vector3 } from 'three';

// Dent limits. Cumulative displacement is capped so repeated hits cannot push a panel through the
// cabin or out the other side.
const MAX_DISPLACEMENT_METRES = 0.55;
const DENT_RADIUS_BASE = 0.58;
const DENT_RADIUS_RANGE = 0.83;
const DENT_DEPTH = 0.48;
const DENT_STRENGTH_AMOUNT = 45;
// Normals are recalculated at most this long per frame. The rest of a big impact finishes on
// later frames, so a crash never stalls the frame.
const FLUSH_BUDGET_MS = 3;

// Each part gets its working copy when the view is built, so a crash never clones geometry. A part
// only swaps to its copy (and gets its own material clone) on the first hit, and repair swaps it
// back. A fresh view after a car swap reuses the panels already in `panels`, while the imported
// GLB stays pristine for repairs.
export function createBodyDamage(model, panels) {
  const point = new Vector3();
  const offset = new Vector3();
  const vertex = new Vector3();
  const normal = new Vector3();
  const displacement = new Vector3();
  const dirty = new Set();
  const entries = [];

  function attach(part, panel) {
    part.geometry = panel.geometry;
    if (panel.material) part.material = panel.material;
  }

  // The lights controller owns the live material groups on lamp lenses, so a part with a material
  // array keeps its material and only its geometry changes.
  function activatePanel(entry) {
    const { part, source } = entry;
    const material = Array.isArray(part.material) ? null : part.material.clone();
    if (material) material.vertexColors = true;
    entry.panel = { source, paint: part.material, geometry: entry.geometry, material };
    panels.set(part.name, entry.panel);
    attach(part, entry.panel);
  }

  // Builds one part's entry. Rest positions come from the GLB geometry, current ones from the
  // working copy, both in chassis space so adjacent parts fold along the same crease.
  function makeEntry(part, existing) {
    part.updateMatrix();
    const transform = new Matrix4().multiplyMatrices(model.matrix, part.matrix);
    const inverse = transform.clone().invert();
    const source = existing ? existing.source : part.geometry;
    const geometry = existing ? existing.geometry : source.clone();
    if (!geometry.attributes.color) {
      geometry.setAttribute(
        'color',
        new Float32BufferAttribute(new Float32Array(source.attributes.position.count * 3).fill(1), 3),
      );
    }
    const sourcePositions = source.attributes.position;
    const copyPositions = geometry.attributes.position;
    const count = sourcePositions.count;
    const rest = new Float32Array(count * 3);
    const current = new Float32Array(count * 3);
    const box = new Box3();
    for (let i = 0; i < count; i++) {
      vertex.fromBufferAttribute(sourcePositions, i).applyMatrix4(transform);
      rest.set([vertex.x, vertex.y, vertex.z], i * 3);
      box.expandByPoint(vertex);
      vertex.fromBufferAttribute(copyPositions, i).applyMatrix4(transform);
      current.set([vertex.x, vertex.y, vertex.z], i * 3);
    }
    return {
      part,
      source,
      geometry,
      panel: existing ?? null,
      restColour: source.attributes.color ? source.attributes.color.array.slice() : null,
      transform,
      inverse,
      rest,
      current,
      box,
      count,
    };
  }

  // A part that already has a panel (a view rebuilt after a crash) keeps its dented copy.
  model.updateMatrix();
  for (const part of model.children) {
    if (!part.geometry?.attributes?.position) continue;
    const existing = panels.get(part.name);
    const entry = makeEntry(part, existing);
    if (existing) attach(part, existing);
    entries.push(entry);
  }

  function writeVertex(entry, i) {
    const o = i * 3;
    vertex.set(entry.current[o], entry.current[o + 1], entry.current[o + 2]).applyMatrix4(entry.inverse);
    entry.geometry.attributes.position.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }

  function dent({ point: contact, outward, amount }) {
    if (!(amount > 0)) return;
    point.copy(contact);
    normal.copy(outward).normalize();
    const strength = Math.min(1, Math.sqrt(amount / DENT_STRENGTH_AMOUNT));
    const radius = DENT_RADIUS_BASE + DENT_RADIUS_RANGE * strength;
    const depth = DENT_DEPTH * strength;
    const radiusSq = radius * radius;

    for (const entry of entries) {
      if (entry.box.distanceToPoint(point) > radius) continue;
      const { current, rest, count } = entry;
      let changed = false;
      for (let i = 0; i < count; i++) {
        const o = i * 3;
        offset.set(current[o] - point.x, current[o + 1] - point.y, current[o + 2] - point.z);
        const distance = offset.lengthSq() / radiusSq;
        if (distance >= 1) continue;
        if (!entry.panel) activatePanel(entry);
        const weight = (1 - distance) ** 2;
        const fold = Math.sin(24 * offset.y + 7 * offset.x + 11 * offset.z);
        const crush = depth * weight;
        vertex.set(current[o], current[o + 1], current[o + 2]);
        vertex.addScaledVector(normal, -crush * (1 + 0.23 * fold));
        vertex.y += crush * (0.34 + 0.18 * fold);
        // Cap the total displacement from the rest position.
        displacement.set(vertex.x - rest[o], vertex.y - rest[o + 1], vertex.z - rest[o + 2]);
        if (displacement.length() > MAX_DISPLACEMENT_METRES) displacement.setLength(MAX_DISPLACEMENT_METRES);
        current[o] = rest[o] + displacement.x;
        current[o + 1] = rest[o + 1] + displacement.y;
        current[o + 2] = rest[o + 2] + displacement.z;
        writeVertex(entry, i);
        const colours = entry.geometry.attributes.color;
        const shade = 1 - weight * strength * (0.55 + 0.28 * fold);
        colours.setXYZ(i, colours.getX(i) * shade, colours.getY(i) * shade, colours.getZ(i) * shade);
        changed = true;
      }
      if (changed) dirty.add(entry);
    }
  }

  // Recomputes normals and bounds for changed parts, within the frame budget. Call once per frame.
  function flush() {
    const start = performance.now();
    for (const entry of dirty) {
      const { geometry } = entry;
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      dirty.delete(entry);
      if (performance.now() - start >= FLUSH_BUDGET_MS) break;
    }
  }

  // Puts every part back to its GLB geometry and paint, and clears the panel map.
  function repair() {
    for (const entry of entries) {
      if (entry.panel) {
        entry.part.geometry = entry.source;
        if (entry.panel.material) entry.part.material = entry.panel.paint;
        entry.panel.material?.dispose();
        panels.delete(entry.part.name);
        entry.panel = null;
        entry.current.set(entry.rest);
        for (let i = 0; i < entry.count; i++) writeVertex(entry, i);
        if (entry.restColour) entry.geometry.attributes.color.array.set(entry.restColour);
        else entry.geometry.attributes.color.array.fill(1);
        dirty.add(entry);
      }
    }
    flush();
  }

  return { dent, flush, repair };
}
