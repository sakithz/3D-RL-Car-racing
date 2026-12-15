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
// Vertices moved per chunk. A big part is split into chunks so no single step holds the frame.
const VERTEX_CHUNK = 1024;

// Memory stays proportional to the damage: a part costs nothing until it is first hit, and repair
// frees its copy. A view rebuilt after a car swap reuses the panels already in `panels`.
export function createBodyDamage(model, panels) {
  const point = new Vector3();
  const offset = new Vector3();
  const vertex = new Vector3();
  const normal = new Vector3();
  const displacement = new Vector3();
  const dirty = new Set();
  // Hits waiting to be applied, one per affected part. flush() works through them within its budget.
  const pending = [];
  const entries = [];

  function attach(part, panel) {
    part.geometry = panel.geometry;
    if (panel.material) part.material = panel.material;
  }

  // Creates a part's working copy on its first hit.
  function activatePanel(entry) {
    const { part, source } = entry;
    const geometry = source.clone();
    if (!geometry.attributes.color) {
      geometry.setAttribute(
        'color',
        new Float32BufferAttribute(new Float32Array(source.attributes.position.count * 3).fill(1), 3),
      );
    }
    // The lights controller owns the live material groups on lamp lenses, so a part with a material
    // array keeps its material and only its geometry changes.
    const material = Array.isArray(part.material) ? null : part.material.clone();
    if (material) material.vertexColors = true;
    entry.panel = { source, paint: part.material, geometry, material };
    entry.geometry = geometry;
    panels.set(part.name, entry.panel);
    attach(part, entry.panel);
  }

  // Chassis-space rest and current positions, built on a part's first hit and freed on repair.
  function ensureArrays(entry) {
    if (entry.rest) return;
    const sourcePositions = entry.source.attributes.position;
    const copyPositions = entry.geometry.attributes.position;
    const count = entry.count;
    entry.rest = new Float32Array(count * 3);
    entry.current = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      vertex.fromBufferAttribute(sourcePositions, i).applyMatrix4(entry.transform);
      entry.rest.set([vertex.x, vertex.y, vertex.z], i * 3);
      vertex.fromBufferAttribute(copyPositions, i).applyMatrix4(entry.transform);
      entry.current.set([vertex.x, vertex.y, vertex.z], i * 3);
    }
  }

  // Cheap per-part data: the transform to chassis space and an approximate bounds box.
  function makeEntry(part, existing) {
    part.updateMatrix();
    const transform = new Matrix4().multiplyMatrices(model.matrix, part.matrix);
    const source = existing ? existing.source : part.geometry;
    if (!source.boundingBox) source.computeBoundingBox();
    return {
      part,
      source,
      transform,
      inverse: transform.clone().invert(),
      box: new Box3().copy(source.boundingBox).applyMatrix4(transform),
      count: source.attributes.position.count,
      panel: existing ?? null,
      geometry: existing ? existing.geometry : null,
      rest: null,
      current: null,
    };
  }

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

  // Queues a hit on every part near the contact. The work runs in flush, a few parts per frame.
  function dent({ point: contact, outward, amount }) {
    if (!(amount > 0)) return;
    const strength = Math.min(1, Math.sqrt(amount / DENT_STRENGTH_AMOUNT));
    const radius = DENT_RADIUS_BASE + DENT_RADIUS_RANGE * strength;
    const hit = {
      point: new Vector3(contact.x, contact.y, contact.z),
      normal: new Vector3(outward.x, outward.y, outward.z).normalize(),
      strength,
      radius,
      depth: DENT_DEPTH * strength,
    };
    for (const entry of entries) {
      if (entry.box.distanceToPoint(hit.point) > radius) continue;
      pending.push({ entry, hit, next: 0, changed: false });
    }
  }

  // Applies the next chunk of one queued hit to its part: moves vertices and darkens them where
  // they were pushed in. Sets item.next to the first vertex still to do.
  function applyChunk(item) {
    const { entry, hit } = item;
    if (item.next === 0) {
      if (!entry.panel) activatePanel(entry);
      ensureArrays(entry);
    }
    const { point, normal, strength, radius, depth } = hit;
    const radiusSq = radius * radius;
    const { current, rest, count } = entry;
    const stop = Math.min(count, item.next + VERTEX_CHUNK);
    let changed = false;
    for (let i = item.next; i < stop; i++) {
      const o = i * 3;
      offset.set(current[o] - point.x, current[o + 1] - point.y, current[o + 2] - point.z);
      const distance = offset.lengthSq() / radiusSq;
      if (distance >= 1) continue;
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
    item.next = stop;
    item.changed ||= changed;
    if (stop >= count && item.changed) dirty.add(entry);
  }

  // Applies queued hits and recomputes normals and bounds, within the frame budget. Call once per frame.
  function flush() {
    const start = performance.now();
    while (pending.length && performance.now() - start < FLUSH_BUDGET_MS) {
      const item = pending[0];
      applyChunk(item);
      if (item.next >= item.entry.count) pending.shift();
    }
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
    // True while hits or normals are still waiting, so the caller knows to keep flushing.
    return pending.length > 0 || dirty.size > 0;
  }

  // Puts every damaged part back to its GLB geometry and paint, frees its copy, and clears the panel map.
  function repair() {
    pending.length = 0;
    for (const entry of entries) {
      if (!entry.panel) continue;
      entry.part.geometry = entry.source;
      if (entry.panel.material) entry.part.material = entry.panel.paint;
      entry.geometry.dispose();
      entry.panel.material?.dispose();
      panels.delete(entry.part.name);
      dirty.delete(entry);
      Object.assign(entry, { panel: null, geometry: null, rest: null, current: null });
    }
  }

  return { dent, flush, repair };
}
