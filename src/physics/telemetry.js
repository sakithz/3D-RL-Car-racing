import { PHYSICS } from '../config.js';

export function conditions({ ambientC = 20, wetness = 0, torqueScale = 1, gripScale = 1 } = {}) {
  for (const [key, n, lo, hi] of [['ambientC', ambientC, -40, 60], ['wetness', wetness, 0, 1],
    ['torqueScale', torqueScale, 0.5, 1.5], ['gripScale', gripScale, 0.5, 1.5]]) {
    if (!Number.isFinite(n) || n < lo || n > hi) throw new RangeError(key);
  }
  return { ambientC, wetness, torqueScale, gripScale };
}

export function longitudinal(body) {
  const v = body.linvel();
  const q = body.rotation();
  const sin = 2 * (q.x * q.z + q.w * q.y);
  const cos = 1 - 2 * (q.x ** 2 + q.y ** 2);
  const scale = Math.max(1e-6, Math.hypot(sin, cos));
  return { forward: (sin * v.x + cos * v.z) / scale, lateral: (cos * v.x - sin * v.z) / scale };
}

export function instruments({ latencyMs = 0, seed = 1, speedNoise = 0, yawNoise = 0 } = {}) {
  if (![latencyMs, speedNoise, yawNoise].every(n => Number.isFinite(n) && n >= 0)
      || latencyMs > 5000 || !Number.isInteger(seed)) throw new RangeError('Invalid sensor or delay settings');
  const dt = PHYSICS.timeStepSeconds;
  const delay = Math.round(latencyMs / (1000 * dt));
  let random, tick, reading;
  const queue = [];
  function noise() {
    random = (Math.imul(1664525, random) + 1013904223) >>> 0;
    return (random / 2 ** 32 - 0.5) * Math.sqrt(12);
  }
  function sample(car, action, damage) {
    const { forward, lateral } = longitudinal(car.body);
    const yawRadS = car.body.angvel().y;
    reading = {
      timeS: tick++ * dt, speedMps: forward, lateralMps: lateral, yawRadS,
      ...car.powertrain.state, action: { ...action }, damage,
      surfaces: [...car.surfaces], tyres: car.tyres.map(t => ({ ...t })),
      observation: { speedMps: forward + noise() * speedNoise, yawRadS: yawRadS + noise() * yawNoise },
    };
  }
  return {
    reset(car, damage) {
      random = seed;
      tick = 0;
      queue.length = 0;
      sample(car, {}, damage);
    },
    apply(input) {
      queue.push({ ...input });
      return queue.length > delay ? queue.shift() : {};
    },
    sample,
    get reading() { return reading; },
  };
}
