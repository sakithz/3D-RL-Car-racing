import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DynamicDrawUsage,
  LinearFilter,
  MathUtils,
  NormalBlending,
  Points,
  RGBAFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';
import { smokeLoad, smokeProfileFor } from './smokeProfile.js';

const DEFAULT_CAPACITY = 360;
/** Sideways drift of a puff, in metres per second at birth. It eases off as the puff spreads. */
const SWAY_METRES_PER_SEC = 0.35;
/** Each puff sways at its own rate, in radians per second. */
const SWAY_RATE_RADIANS_PER_SEC = [0.8, 1.6];
/** Texture size in pixels, and the noise cells across it. */
const TEXTURE_SIZE = 128;
const TEXTURE_NOISE_CELLS = 5;
const ZERO_VELOCITY = Object.freeze({ x: 0, y: 0, z: 0 });

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (value) => Math.min(1, Math.max(0, value));

function particleValues(particle) {
  const progress = clamp01(particle.age / particle.life);
  const fadeIn = Math.min(1, progress / 0.12);
  const fadeOut = Math.pow(1 - progress, 1.4);
  particle.progress = progress;
  particle.alpha = particle.baseAlpha * fadeIn * fadeOut;
  particle.size = lerp(particle.startSize, particle.endSize, Math.pow(progress, 0.65));
}

/**
 * Pure particle simulation for exhaust smoke. The renderer-independent state
 * can be stepped in tests and headless tools.
 */
export function createSmokeSimulation({ capacity = DEFAULT_CAPACITY, random = Math.random } = {}) {
  const particles = [];
  const portPosition = new Vector3();
  const portDirection = new Vector3();
  const worldDirection = new Vector3();
  let nextPort = 0;
  let accumulator = 0;
  let lastLoad = 0;

  function spawn(profile, port, state) {
    const quaternion = state.quaternion;
    const position = state.position;
    portPosition.fromArray(port.position);
    if (quaternion) portPosition.applyQuaternion(quaternion);
    if (position) portPosition.add(position);
    // A small random offset across the pipe mouth keeps puffs from stacking.
    const jitter = profile.startSize * 0.35;
    portPosition.x += (random() - 0.5) * jitter;
    portPosition.y += (random() - 0.5) * jitter;
    portPosition.z += (random() - 0.5) * jitter;

    portDirection.fromArray(port.direction).normalize();
    if (quaternion) portDirection.applyQuaternion(quaternion);
    worldDirection.copy(portDirection);
    worldDirection.multiplyScalar(profile.jetSpeed * (0.75 + 0.5 * random()));
    worldDirection.x += (random() - 0.5) * 2 * profile.spread;
    worldDirection.y += (random() - 0.5) * 2 * profile.spread * 0.6 + 0.55;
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
      spin: (random() - 0.5) * 0.9,
      swayPhase: random() * Math.PI * 2,
      swayRate: lerp(SWAY_RATE_RADIANS_PER_SEC[0], SWAY_RATE_RADIANS_PER_SEC[1], random()),
      baseAlpha: profile.opacity * (0.55 + 0.45 * lastLoad),
      startSize: profile.startSize * (0.85 + 0.3 * random()),
      endSize: profile.endSize * (0.8 + 0.4 * random()),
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
    const profile = smokeProfileFor(state.id);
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
      particle.velocity.y = particle.velocity.y * drag + profile.rise * dt;
      particle.position.addScaledVector(particle.velocity, dt);
      const sway = SWAY_METRES_PER_SEC * (1 - particle.progress) * Math.sin(particle.age * particle.swayRate + particle.swayPhase);
      particle.position.x += sway * dt;
      particle.position.z += sway * 0.5 * dt;
      particle.angle += particle.spin * dt;
      particleValues(particle);
    }

    lastLoad = smokeLoad({ speedKmh: state.speedKmh, throttle: state.throttle, rpm: state.rpm });
    accumulator += profile.ratePerSecond * lastLoad * dt;
    const ports = profile.ports;
    while (accumulator >= 1) {
      accumulator -= 1;
      spawn(profile, ports[nextPort % ports.length], state);
      nextPort += 1;
    }
    if (lastLoad === 0) accumulator = Math.min(accumulator, 0.99);
    return particles;
  }

  function clear() {
    particles.length = 0;
    accumulator = 0;
    lastLoad = 0;
    nextPort = 0;
  }

  return {
    particles,
    update,
    clear,
    get load() {
      return lastLoad;
    },
  };
}

/** Hash of two integers to [0, 1). Used for the noise lattice. */
function lattice(x, y) {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** Smooth value noise in [0, 1). */
function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = lattice(xi, yi);
  const b = lattice(xi + 1, yi);
  const c = lattice(xi, yi + 1);
  const d = lattice(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Four octaves of value noise: wispy edges at several scales. */
function layeredNoise(x, y) {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let octave = 0; octave < 4; octave++) {
    sum += amplitude * valueNoise(x * frequency, y * frequency);
    frequency *= 2;
    amplitude *= 0.5;
  }
  return sum;
}

/**
 * Soft puff texture built in memory (no DOM or canvas needed). Dense in the middle, with
 * layered noise breaking up the edge so the puffs read as smoke rather than blobs.
 */
function createSmokeTexture(size = TEXTURE_SIZE) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const edge = clamp01(1 - Math.hypot(u, v));
      const soft = edge * edge * (3 - 2 * edge);
      const noise = layeredNoise((x / size) * TEXTURE_NOISE_CELLS, (y / size) * TEXTURE_NOISE_CELLS);
      const alpha = clamp01(Math.pow(soft, 1.3) * (0.45 + 0.9 * noise));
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
  varying float vAlpha;
  varying float vAngle;
  void main() {
    vAlpha = aAlpha;
    vAngle = aAngle;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float depth = max(-mvPosition.z, 0.0);
    // Fade puffs passing right beside the camera so they do not flash across the screen.
    vAlpha *= smoothstep(0.6, 2.0, depth);
    gl_PointSize = min(aSize * uScale / max(depth, 0.1), 256.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  varying float vAlpha;
  varying float vAngle;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float s = sin(vAngle);
    float c = cos(vAngle);
    uv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + 0.5;
    float alpha = texture2D(uMap, uv).a * vAlpha;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(uColor, alpha);
    #include <colorspace_fragment>
  }
`;

/**
 * Attaches the exhaust smoke particle system to a track viewer. One draw call
 * renders every live puff after the car has been synced for the frame.
 */
export function createExhaustSmoke(viewer, { capacity = DEFAULT_CAPACITY } = {}) {
  const simulation = createSmokeSimulation({ capacity });
  const positions = new Float32Array(capacity * 3);
  const sizes = new Float32Array(capacity);
  const alphas = new Float32Array(capacity);
  const angles = new Float32Array(capacity);

  const geometry = new BufferGeometry();
  const positionAttribute = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage);
  const sizeAttribute = new BufferAttribute(sizes, 1).setUsage(DynamicDrawUsage);
  const alphaAttribute = new BufferAttribute(alphas, 1).setUsage(DynamicDrawUsage);
  const angleAttribute = new BufferAttribute(angles, 1).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', positionAttribute);
  geometry.setAttribute('aSize', sizeAttribute);
  geometry.setAttribute('aAlpha', alphaAttribute);
  geometry.setAttribute('aAngle', angleAttribute);
  geometry.setDrawRange(0, 0);

  const texture = createSmokeTexture();
  const color = new Color();
  const defaultColor = smokeProfileFor('r34').color;
  color.setRGB(defaultColor[0], defaultColor[1], defaultColor[2], SRGBColorSpace);
  const material = new ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uColor: { value: color.clone() },
      uScale: { value: 1 },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: NormalBlending,
  });

  const points = new Points(geometry, material);
  points.name = 'exhaust-smoke';
  points.frustumCulled = false;
  points.renderOrder = 4;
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
    }
    const count = particles.length;
    geometry.setDrawRange(0, count);
    if (count > 0 || drawn > 0) {
      positionAttribute.needsUpdate = true;
      sizeAttribute.needsUpdate = true;
      alphaAttribute.needsUpdate = true;
      angleAttribute.needsUpdate = true;
    }
    drawn = count;
  }

  return {
    points,
    update(dt, state) {
      simulation.update(dt, state);
      upload();
      const profile = smokeProfileFor(state.id);
      material.uniforms.uColor.value.setRGB(
        profile.color[0],
        profile.color[1],
        profile.color[2],
        SRGBColorSpace,
      );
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
