import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { ENGINE } from '../src/car/gearbox.js';
import { createSmokeSimulation } from '../src/car/exhaustSmoke.js';
import { EXHAUST_PORTS, SMOKE_PROFILES, smokeLoad, smokeProfileFor } from '../src/car/smokeProfile.js';

const GOING = { speedKmh: 180, throttle: 1, rpm: 6500 };
const POSE = Object.freeze({
  position: new Vector3(10, 2, -5),
  quaternion: new Quaternion(),
  velocity: new Vector3(0, 0, 40),
});

test('each vehicle has its own exhaust ports and smoke level', () => {
  assert.ok(SMOKE_PROFILES.porsche && SMOKE_PROFILES.g63);
  assert.equal(EXHAUST_PORTS.porsche.length, 2, 'R34 twin rear tips');
  assert.equal(EXHAUST_PORTS.g63.length, 4, 'G63 twin side exits each side');
  for (const id of ['porsche', 'g63']) {
    assert.equal(SMOKE_PROFILES[id].ports, EXHAUST_PORTS[id]);
    for (const port of EXHAUST_PORTS[id]) {
      assert.ok(port.position.every(Number.isFinite));
      assert.ok(Math.hypot(...port.direction) > 0.9);
    }
  }
  const porsche = SMOKE_PROFILES.porsche;
  const g63 = SMOKE_PROFILES.g63;
  assert.ok(g63.level > porsche.level, 'G63 has a higher smoke level');
  assert.ok(g63.ratePerSecond > porsche.ratePerSecond);
  assert.ok(g63.opacity > porsche.opacity);
  assert.ok(g63.endSize > porsche.endSize);
  assert.ok(g63.lifeSeconds[0] > porsche.lifeSeconds[0]);
  assert.equal(smokeProfileFor('unknown'), porsche);
});

test('smoke load is zero at stationary idle and rises with revs and throttle', () => {
  assert.equal(smokeLoad({ speedKmh: 0, throttle: 0, rpm: ENGINE.idleRpm }), 0);
  const revving = smokeLoad({ speedKmh: 0, throttle: 1, rpm: 4500 });
  const moving = smokeLoad({ speedKmh: 100, throttle: 0, rpm: ENGINE.idleRpm });
  const racing = smokeLoad(GOING);
  assert.ok(revving > 0);
  assert.ok(moving > 0, 'moving off throttle leaves a light trail');
  assert.ok(racing > revving && racing > moving);
  assert.ok(racing <= 1);
  for (const speed of [0, 40, 120, 300]) {
    for (const throttle of [0, 0.5, 1]) {
      const load = smokeLoad({ speedKmh: speed, throttle });
      assert.ok(load >= 0 && load <= 1, `${speed} km/h at ${throttle} gave ${load}`);
    }
  }
});

test('smoke only emits while the engine is loaded or the car is moving', () => {
  const simulation = createSmokeSimulation({ random: () => 0.5 });
  const idle = { id: 'porsche', ...POSE, speedKmh: 0, throttle: 0, rpm: ENGINE.idleRpm };
  for (let i = 0; i < 180; i++) simulation.update(1 / 60, idle);
  assert.equal(simulation.particles.length, 0);
  assert.equal(simulation.load, 0);

  const racing = { id: 'porsche', ...POSE, velocity: new Vector3(), ...GOING };
  for (let i = 0; i < 30; i++) simulation.update(1 / 60, racing);
  assert.ok(simulation.particles.length > 0);
  for (const particle of simulation.particles) {
    assert.ok(particle.age < particle.life);
    assert.ok(particle.size >= particle.startSize - 1e-9);
    const nearest = Math.min(
      ...EXHAUST_PORTS.porsche.map((port) =>
        new Vector3(...port.position).add(POSE.position).distanceTo(particle.position),
      ),
    );
    // Puffs start at a tip and have only drifted a little in half a second.
    assert.ok(nearest < 2, `puff is ${nearest} m from the exhaust`);
  }
});

test('the heavier vehicle makes more smoke under the same driving', () => {
  const porsche = createSmokeSimulation({ random: () => 0.5 });
  const g63 = createSmokeSimulation({ random: () => 0.5 });
  for (let i = 0; i < 45; i++) {
    porsche.update(1 / 60, { id: 'porsche', ...POSE, ...GOING });
    g63.update(1 / 60, { id: 'g63', ...POSE, ...GOING });
  }
  assert.ok(g63.particles.length > porsche.particles.length);
  const meanAlpha = (sim) => sim.particles.reduce((sum, p) => sum + p.baseAlpha, 0) / sim.particles.length;
  assert.ok(meanAlpha(g63) > meanAlpha(porsche));
});

test('smoke puffs age, drift and expire; clear removes the trail', () => {
  const simulation = createSmokeSimulation({ random: () => 0.5 });
  const racing = { id: 'g63', ...POSE, ...GOING };
  for (let i = 0; i < 20; i++) simulation.update(1 / 60, racing);
  const first = simulation.particles[0];
  const start = first.position.clone();
  simulation.update(0.1, racing);
  assert.ok(first.age > 0);
  if (simulation.particles.includes(first)) assert.notDeepEqual(first.position.toArray(), start.toArray());

  simulation.update(3, { id: 'g63', ...POSE, speedKmh: 0, throttle: 0, rpm: ENGINE.idleRpm });
  assert.equal(simulation.particles.length, 0);
  simulation.update(1 / 60, racing);
  assert.ok(simulation.particles.length > 0);
  simulation.clear();
  assert.equal(simulation.particles.length, 0);
  assert.equal(simulation.load, 0);
});

test('exhaust ports follow the car pose and exhaust direction', () => {
  const simulation = createSmokeSimulation({ random: () => 0.5 });
  const rotated = {
    id: 'porsche',
    position: new Vector3(100, 5, 100),
    quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI),
    velocity: new Vector3(0, 0, 0),
    ...GOING,
  };
  for (let i = 0; i < 15; i++) simulation.update(1 / 60, rotated);
  assert.ok(simulation.particles.length > 0);
  const particle = simulation.particles[0];
  // Two rear tips at z=-2.33 rotate to +z=2.33 around the car's position.
  assert.ok(Math.abs(particle.position.x - 100) < 1.5);
  assert.ok(Math.abs(particle.position.z - (100 + 2.33)) < 1.5);
  // Exhaust blows backwards (-z local), which points +z in world after the half turn.
  assert.ok(particle.velocity.z > 0.5);
});
