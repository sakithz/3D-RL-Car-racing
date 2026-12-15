import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DynamicDrawUsage,
  LinearFilter,
  MathUtils,
  Points,
  RGBAFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';
import { backfireKind, flameProfileFor } from './flameProfile.js';
import { layeredNoise } from './noise.js';

const DEFAULT_CAPACITY = 160;
/** Each flame flickers at its own rate, in radians per second, and by this fraction of its brightness. */
const FLICKER_RATE_RADIANS_PER_SEC = [16, 26];
const FLICKER_DEPTH = 0.3;
/** Flame texture size in pixels, and the noise cells across it. */
const TEXTURE_SIZE = 96;
const TEXTURE_NOISE_CELLS = 4;
const ZERO_VELOCITY = Object.freeze({ x: 0, y: 0, z: 0 });

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (value) => Math.min(1, Math.max(0, value));

function particleValues(particle) {
  const progress = clamp01(particle.age / particle.life);
  const fadeIn = Math.min(1, progress / 0.08);
  const fadeOut = Math.pow(1 - progress, 1.2);
  // Two sine waves give an irregular, fire-like flicker.
  const wave = Math.sin(particle.age * particle.flickerRate + particle.flickerPhase)
    + 0.5 * Math.sin(particle.age * particle.flickerRate * 1.7 + particle.flickerPhase * 2.3);
  const flicker = 1 - FLICKER_DEPTH * (0.5 + 0.25 * wave);
  particle.progress = progress;
  particle.alpha = particle.baseAlpha * fadeIn * fadeOut * flicker;
  particle.size = lerp(particle.startSize, particle.endSize, Math.pow(progress, 0.55)) * (1 + 0.08 * wave);
}

/**
 * Pure backfire flame simulation. A backfire bursts from the exhaust ports as
 * a short queue of pops after a high-rev lift-off or an upshift.
 */
export function createFlameSimulation({ capacity = DEFAULT_CAPACITY, random = Math.random } = {}) {
  const particles = [];
  const pending = [];
  const portPosition = new Vector3();
  const portDirection = new Vector3();
  const worldDirection = new Vector3();
  let nextPort = 0;
  let previous = null;
  let previousId = null;
  let cooldown = 0;
  let lastKind = null;
  let lastBurstSize = 0;

  function scheduleBurst(profile, kind) {
    const [min, max] = profile.burst;
    const count = min + Math.floor(random() * (max - min + 1));
    cooldown = profile.cooldown * (kind === 'upshift' ? 0.7 : 1);
    for (let i = 0; i < count; i++) {
      pending.push({
        delay: random() * profile.burstWindow,
        portIndex: nextPort % profile.ports.length,
      });
      nextPort += 1;
    }
    lastBurstSize = count;
  }

  function spawn(profile, portIndex, state) {
    const quaternion = state.quaternion;
    const position = state.position;
    const port = profile.ports[portIndex % profile.ports.length];
    portPosition.fromArray(port.position);
    if (quaternion) portPosition.applyQuaternion(quaternion);
    if (position) portPosition.add(position);
    const jitter = profile.startSize * 0.22;
    portPosition.x += (random() - 0.5) * jitter;
    portPosition.y += (random() - 0.5) * jitter;
    portPosition.z += (random() - 0.5) * jitter;

    portDirection.fromArray(port.direction).normalize();
    if (quaternion) portDirection.applyQuaternion(quaternion);
    worldDirection.copy(portDirection);
    worldDirection.multiplyScalar(profile.jetSpeed * (0.7 + 0.6 * random()));
    worldDirection.x += (random() - 0.5) * 2 * profile.spread;
    worldDirection.y += (random() - 0.5) * 2 * profile.spread * 0.55 + profile.rise;
    worldDirection.z += (random() - 0.5) * 2 * profile.spread;

    const velocity = state.velocity ?? ZERO_VELOCITY;
    const particleVelocity = new Vector3(
      velocity.x * profile.inherit + worldDirection.x,
      velocity.y * profile.inherit + worldDirection.y,
      velocity.z * profile.inherit + worldDirection.z,
    );
    const life = lerp(profile.lifeSeconds[0], profile.lifeSeconds[1], random());
    const particle = {
      position: portPosition.clone(),
      velocity: particleVelocity,
      age: 0,
      life,
      angle: random() * Math.PI * 2,
      spin: (random() - 0.5) * 2.4,
      flickerPhase: random() * Math.PI * 2,
      flickerRate: lerp(FLICKER_RATE_RADIANS_PER_SEC[0], FLICKER_RATE_RADIANS_PER_SEC[1], random()),
      baseAlpha: profile.opacity * (0.7 + 0.3 * random()),
      startSize: profile.startSize * (0.8 + 0.4 * random()),
      endSize: profile.endSize * (0.75 + 0.5 * random()),
      progress: 0,
      alpha: 0,
      size: 0,
    };
    particleValues(particle);
    if (particles.length >= capacity) particles.shift();
    particles.push(particle);
  }

  function update(dt, state = {}) {
    if (!(dt > 0)) return particles;
    const id = state.id ?? previousId ?? 'porsche';
    const profile = flameProfileFor(id);
    if (id !== previousId) {
      previous = null;
      pending.length = 0;
      cooldown = 0;
      previousId = id;
    }
    cooldown = Math.max(0, cooldown - dt);

    const sample = {
      throttle: clamp01(state.throttle ?? 0),
      rpm: state.rpm ?? 0,
      speedKmh: state.speedKmh ?? 0,
    };
    if (previous && cooldown <= 0) {
      const kind = backfireKind(previous, sample, profile);
      if (kind) scheduleBurst(profile, kind);
      lastKind = kind ?? lastKind;
    }
    previous = sample;

    const drag = Math.exp(-profile.drag * dt);
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i];
      particle.age += dt;
      if (particle.age >= particle.life) {
        particles.splice(i, 1);
        continue;
      }
      particle.velocity.x *= drag;
      particle.velocity.z *= drag;
      particle.velocity.y = particle.velocity.y * drag + profile.rise * 0.4 * dt;
      particle.position.addScaledVector(particle.velocity, dt);
      particle.angle += particle.spin * dt;
      particleValues(particle);
    }

    for (let i = pending.length - 1; i >= 0; i--) {
      const pop = pending[i];
      pop.delay -= dt;
      if (pop.delay > 0) continue;
      pending.splice(i, 1);
      spawn(profile, pop.portIndex, state);
    }
    return particles;
  }

  function clear() {
    particles.length = 0;
    pending.length = 0;
    previous = null;
    previousId = null;
    cooldown = 0;
    lastKind = null;
    lastBurstSize = 0;
    nextPort = 0;
  }

  return {
    particles,
    update,
    clear,
    get pendingCount() {
      return pending.length;
    },
    get lastKind() {
      return lastKind;
    },
    get lastBurstSize() {
      return lastBurstSize;
    },
  };
}

/**
 * Flame puff texture built in memory: a tongue-shaped blob with a noisy, ragged edge.
 * The hot core is added in the shader.
 */
function createFlameTexture(size = TEXTURE_SIZE) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      // Narrow toward +v so the blob tapers into a tongue.
      const taper = 1 - 0.35 * Math.max(0, v);
      const edge = clamp01(1 - Math.hypot(u / taper, v * 0.9));
      const noise = layeredNoise((x / size) * TEXTURE_NOISE_CELLS, (y / size) * TEXTURE_NOISE_CELLS);
      const alpha = clamp01(Math.pow(edge, 1.4) * (0.35 + 0.95 * noise));
      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = Math.round(alpha * 255);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

const VERTEX_SHADER = `
  uniform float uScale;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aAngle;
  attribute float aProgress;
  varying float vAlpha;
  varying float vAngle;
  varying float vProgress;
  void main() {
    vAlpha = aAlpha;
    vAngle = aAngle;
    vProgress = aProgress;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float depth = max(-mvPosition.z, 0.0);
    vAlpha *= smoothstep(0.25, 1.2, depth);
    gl_PointSize = min(aSize * uScale / max(depth, 0.1), 256.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform vec3 uCore;
  uniform vec3 uEnd;
  varying float vAlpha;
  varying float vAngle;
  varying float vProgress;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float s = sin(vAngle);
    float c = cos(vAngle);
    uv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + 0.5;
    float mask = texture2D(uMap, uv).a;
    float alpha = mask * vAlpha;
    if (alpha < 0.006) discard;
    float distanceFromCentre = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.4, 0.03, distanceFromCentre);
    vec3 hot = mix(uColor, uCore, core * (1.0 - smoothstep(0.12, 0.65, vProgress)));
    vec3 color = mix(hot, uEnd, smoothstep(0.55, 1.0, vProgress));
    gl_FragColor = vec4(color * (0.85 + 0.55 * core), alpha);
    #include <colorspace_fragment>
  }
`;

/**
 * Attaches the exhaust backfire flame particle system to a track viewer.
 * One additive draw call renders every live pop after the car has been synced.
 */
export function createExhaustFlames(viewer, { capacity = DEFAULT_CAPACITY } = {}) {
  const simulation = createFlameSimulation({ capacity });
  const positions = new Float32Array(capacity * 3);
  const sizes = new Float32Array(capacity);
  const alphas = new Float32Array(capacity);
  const angles = new Float32Array(capacity);
  const progresses = new Float32Array(capacity);

  const geometry = new BufferGeometry();
  const positionAttribute = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage);
  const sizeAttribute = new BufferAttribute(sizes, 1).setUsage(DynamicDrawUsage);
  const alphaAttribute = new BufferAttribute(alphas, 1).setUsage(DynamicDrawUsage);
  const angleAttribute = new BufferAttribute(angles, 1).setUsage(DynamicDrawUsage);
  const progressAttribute = new BufferAttribute(progresses, 1).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', positionAttribute);
  geometry.setAttribute('aSize', sizeAttribute);
  geometry.setAttribute('aAlpha', alphaAttribute);
  geometry.setAttribute('aAngle', angleAttribute);
  geometry.setAttribute('aProgress', progressAttribute);
  geometry.setDrawRange(0, 0);

  const texture = createFlameTexture();
  const color = new Color();
  const core = new Color();
  const end = new Color();
  const applyColors = (profile) => {
    color.setRGB(profile.color[0], profile.color[1], profile.color[2], SRGBColorSpace);
    core.setRGB(profile.coreColor[0], profile.coreColor[1], profile.coreColor[2], SRGBColorSpace);
    end.setRGB(profile.endColor[0], profile.endColor[1], profile.endColor[2], SRGBColorSpace);
  };
  applyColors(flameProfileFor('porsche'));
  const material = new ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uColor: { value: color.clone() },
      uCore: { value: core.clone() },
      uEnd: { value: end.clone() },
      uScale: { value: 1 },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: AdditiveBlending,
  });

  const points = new Points(geometry, material);
  points.name = 'exhaust-flames';
  points.frustumCulled = false;
  points.renderOrder = 5;
  viewer.scene.add(points);

  const drawingBuffer = new Vector2();
  let drawn = 0;

  function upload() {
    const particles = simulation.particles;
    for (let i = 0; i < particles.length; i++) {
      const particle = particles[i];
      positions[i * 3] = particle.position.x;
      positions[i * 3 + 1] = particle.position.y;
      positions[i * 3 + 2] = particle.position.z;
      sizes[i] = particle.size;
      alphas[i] = particle.alpha;
      angles[i] = particle.angle;
      progresses[i] = particle.progress;
    }
    const count = particles.length;
    geometry.setDrawRange(0, count);
    if (count > 0 || drawn > 0) {
      positionAttribute.needsUpdate = true;
      sizeAttribute.needsUpdate = true;
      alphaAttribute.needsUpdate = true;
      angleAttribute.needsUpdate = true;
      progressAttribute.needsUpdate = true;
    }
    drawn = count;
  }

  return {
    points,
    update(dt, state) {
      simulation.update(dt, state);
      upload();
      applyColors(flameProfileFor(state.id));
      material.uniforms.uColor.value.copy(color);
      material.uniforms.uCore.value.copy(core);
      material.uniforms.uEnd.value.copy(end);
      viewer.renderer.getDrawingBufferSize(drawingBuffer);
      material.uniforms.uScale.value =
        drawingBuffer.y / (2 * Math.tan(MathUtils.degToRad(viewer.camera.fov) * 0.5));
    },
    clear() {
      simulation.clear();
      upload();
    },
    get particleCount() {
      return simulation.particles.length;
    },
    dispose() {
      viewer.scene.remove(points);
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
