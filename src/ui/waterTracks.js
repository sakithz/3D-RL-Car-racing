import { DataTexture, LinearFilter, RGFormat, Vector2 } from 'three';

// Red is water cleared by tread. Green is the outward-moving ridge on each side.
// Keep a short history in world coordinates so tracks stay on the road through turns.
const resolution = 512;
const extent = 32;
const pixels = resolution / extent;
const lifetime = 3;
const maxSegments = 4 * 60 * lifetime;
const clamp = x => Math.max(0, Math.min(1, x));

export function createWaterTracks() {
  const data = new Uint8Array(resolution * resolution * 2);
  const texture = new DataTexture(data, resolution, resolution, RGFormat);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  const origin = new Vector2();
  const previous = Array(4).fill(null);
  const segments = Array.from({ length: maxSegments }, () => ({}));
  let next = 0, count = 0, clock = 0;

  function clear() {
    count = next = clock = 0;
    previous.fill(null);
    data.fill(0);
    texture.needsUpdate = true;
  }

  function sample(car) {
    car.surfaces.forEach((surface, i) => {
      if ((surface !== 'asphalt' && surface !== 'kerb') || !car.controller.wheelIsInContact(i)) {
        previous[i] = null;
        return;
      }
      const { x, z } = car.controller.wheelContactPoint(i);
      const last = previous[i];
      const length = last ? Math.hypot(x - last.x, z - last.z) : 0;
      // Short pieces overlap almost completely, and every piece is redrawn each frame.
      if (last && length < 0.25) return;
      if (last && length < 5) {
        const v = car.body.linvel();
        const speed = Math.hypot(v.x, v.z);
        Object.assign(segments[next], {
          x: last.x, z: last.z, dx: x - last.x, dz: z - last.z, time: clock,
          halfWidth: car.spec.wheels[i].width / 2, strength: 0.45 + 0.55 * clamp(speed / 28),
        });
        next = (next + 1) % maxSegments;
        count = Math.min(maxSegments, count + 1);
      }
      previous[i] = { x, z };
    });
  }

  function stamp(s, age, duration) {
    const x = (s.x - origin.x) * pixels;
    const z = (s.z - origin.y) * pixels;
    const dx = s.dx * pixels, dz = s.dz * pixels;
    const length2 = dx * dx + dz * dz;
    const width = s.halfWidth * pixels;
    const ridge = width + pixels * (0.035 + s.strength * 0.48 * (1 - Math.exp(-age * 4)));
    const radius = ridge + 3;
    const x0 = Math.max(0, Math.floor(x + Math.min(0, dx) - radius));
    const x1 = Math.min(resolution, Math.ceil(x + Math.max(0, dx) + radius));
    const z0 = Math.max(0, Math.floor(z + Math.min(0, dz) - radius));
    const z1 = Math.min(resolution, Math.ceil(z + Math.max(0, dz) + radius));
    const clearing = 255 * s.strength * (1 - age / duration);
    const wave = 255 * s.strength * Math.exp(-age * 3.2);
    // Nothing is drawn further than `reach` from the segment, so each row only visits the pixels
    // near the segment's line, and the square root is skipped for the rest.
    const tread = width + 0.65;
    const reach = Math.max(ridge + 2, tread) + 0.001;
    const reach2 = reach * reach;
    const band = reach * Math.sqrt(length2);
    const steep = Math.abs(dz) > 1e-6;
    for (let j = z0; j < z1; j++) {
      const v = j + 0.5 - z;
      let from = x0, to = x1;
      if (steep) {
        const a = (v * dx - band) / dz, b = (v * dx + band) / dz;
        from = Math.max(x0, Math.floor(x - 0.5 + Math.min(a, b)));
        to = Math.min(x1, Math.ceil(x - 0.5 + Math.max(a, b)) + 1);
      }
      for (let i = from; i < to; i++) {
        const u = i + 0.5 - x;
        const t = clamp((u * dx + v * dz) / length2);
        const d2 = (u - t * dx) ** 2 + (v - t * dz) ** 2;
        if (d2 > reach2) continue;
        const distance = Math.sqrt(d2);
        const index = 2 * (j * resolution + i);
        if (distance < tread) {
          const red = clearing * clamp(tread - distance);
          if (red > data[index]) data[index] = red;
        }
        const off = Math.abs(distance - ridge);
        if (off < 2) {
          const green = wave * clamp(1 - off / 2);
          if (green > data[index + 1]) data[index + 1] = green;
        }
      }
    }
  }

  function update(dt, position, intensity) {
    clock += dt;
    if (!intensity) {
      if (count || previous.some(Boolean)) clear();
      return;
    }
    if (!count) return;
    // Align to texels to prevent shimmer as the local texture follows the car.
    origin.set(Math.floor(position.x * pixels) / pixels - extent / 2,
      Math.floor(position.z * pixels) / pixels - extent / 2);
    data.fill(0);
    const duration = lifetime / (0.5 + intensity);
    for (let k = 0; k < count; k++) {
      const segment = segments[(next + maxSegments - 1 - k) % maxSegments];
      const age = clock - segment.time;
      if (age >= duration) {
        count = k;
        break;
      }
      stamp(segment, age, duration);
    }
    texture.needsUpdate = true;
  }
  return { texture, origin, extent, clear, sample, update };
}
