import { Box3, Matrix4, Vector3 } from 'three';

// Dent limits. Cumulative displacement is capped so repeated hits cannot push a panel through the
// cabin or out the other side.
const MAX_DISPLACEMENT_METRES = 0.55;
const DENT_RADIUS_BASE = 0.58;
const DENT_RADIUS_RANGE = 0.83;
const DENT_DEPTH = 0.48;
const DENT_STRENGTH_AMOUNT = 45;
// All per-vertex work, including the first impact, is sliced across frames.
const FLUSH_BUDGET_MS = 3;
// Vertices moved per chunk. A big part is split into chunks so no single step holds the frame.
const VERTEX_CHUNK = 1024;

// Memory stays proportional to the damage: a part costs nothing until it is first hit, and repair
// frees its copy. A view rebuilt after a car swap reuses the panels already in `panels`.
export function createBodyDamage(model, panels) {
  const rest = new Vector3();
  const offset = new Vector3();
  const vertex = new Vector3();
  const surface = new Vector3();
  const displacement = new Vector3();

  // Hits waiting to be applied, one per affected part. flush() works through them within its budget.
  const pending = [];
  const entries = [];

  function attach(part, panel) {
    part.geometry = panel.geometry;
  }

  // Reuse the live material so the first collision never compiles a new shader.
  // Only allocate a working geometry once a vertex actually falls inside a dent.
  function activatePanel(entry) {
    const { part, source } = entry;
    const geometry = source.clone();
    entry.panel = { source, paint: part.material, geometry };
    entry.geometry = geometry;
    panels.set(part.name, entry.panel);
    attach(part, entry.panel);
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

  // Queues a hit on every part near the contact. The work runs in flush, a few parts per frame.
  function dent({ point: contact, outward, amount }) {
    if (!(amount > 0)) return;
    const strength = Math.min(1, Math.sqrt(amount / DENT_STRENGTH_AMOUNT));
    const radius = DENT_RADIUS_BASE + DENT_RADIUS_RANGE * strength;
    const hit = {
      point: new Vector3(contact.x, contact.y, contact.z),
      normal: new Vector3(outward.x, outward.y, outward.z).normalize(),
      radius,
      depth: DENT_DEPTH * strength,
    };
    for (const entry of entries) {
      if (entry.box.distanceToPoint(hit.point) > radius) continue;
      pending.push({ entry, hit, next: 0 });
    }
  }

  function applyChunk(item) {
    const { entry, hit } = item;
    const { point, normal, radius, depth } = hit;
    const radiusSq = radius * radius;
    const stop = Math.min(entry.count, item.next + VERTEX_CHUNK);
    const original = entry.source.attributes.position;
    const positions = entry.geometry?.attributes.position ?? original;
    let changed = false;
    for (let i = item.next; i < stop; i++) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(entry.transform);
      offset.subVectors(vertex, point);
      const distance = offset.lengthSq() / radiusSq;
      if (distance >= 1) continue;
      const weight = (1 - distance) ** 2;
      const fold = Math.sin(24 * offset.y + 7 * offset.x + 11 * offset.z);
      const crush = depth * weight;
      if (!entry.panel) activatePanel(entry);
      rest.fromBufferAttribute(original, i).applyMatrix4(entry.transform);
      vertex.addScaledVector(normal, -crush * (1 + 0.23 * fold));
      vertex.y += crush * (0.34 + 0.18 * fold);
      // Cap the total displacement from the rest position.
      displacement.subVectors(vertex, rest);
      if (displacement.length() > MAX_DISPLACEMENT_METRES) displacement.setLength(MAX_DISPLACEMENT_METRES);
      vertex.addVectors(rest, displacement).applyMatrix4(entry.inverse);
      const { position, normal: normals } = entry.geometry.attributes;
      position.setXYZ(i, vertex.x, vertex.y, vertex.z);
      // Tilt the existing surface normal by the slope of the smooth dent.
      // This keeps authored seams and avoids rescanning every triangle.
      if (normals) {
        surface.fromBufferAttribute(normals, i).transformDirection(entry.transform);
        const slope = -4 * depth * (1 - distance) * surface.dot(normal) / radiusSq;
        surface.addScaledVector(offset, slope).transformDirection(entry.inverse);
        normals.setXYZ(i, surface.x, surface.y, surface.z);
      }
      changed = true;
    }
    if (changed) {
      const { position, normal } = entry.geometry.attributes;
      position.needsUpdate = true;
      if (normal) normal.needsUpdate = true;
    }
    item.next = stop;
  }

  function flush() {
    const start = performance.now();
    while (pending.length && performance.now() - start < FLUSH_BUDGET_MS) {
      const item = pending[0];
      applyChunk(item);
      if (item.next >= item.entry.count) pending.shift();
    }
    return pending.length > 0;
  }

  // Puts every damaged part back to its GLB geometry and paint, frees its copy, and clears the panel map.
  function repair() {
    pending.length = 0;
    for (const entry of entries) {
      if (!entry.panel) continue;
      entry.part.geometry = entry.source;
      entry.geometry.dispose();
      panels.delete(entry.part.name);
      Object.assign(entry, { panel: null, geometry: null });
    }
  }

  return { dent, flush, repair };
}
