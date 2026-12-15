import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { ENGINE, engineRpm } from '../src/car/gearbox.js';
import { EXHAUST_PORTS } from '../src/car/smokeProfile.js';
import { FLAME_PROFILES, backfireKind, flameProfileFor } from '../src/car/flameProfile.js';
import { createFlameSimulation } from '../src/car/exhaustFlames.js';

const POSE = Object.freeze({
  position: new Vector3(10, 2, -5),
  quaternion: new Quaternion(),
  velocity: new Vector3(0, 0, 0),
});
const DT = 1 / 60;

function drive(simulation, frames, state) {
  for (let i = 0; i < frames; i++) simulation.update(DT, state);
}

test('each vehicle has its own backfire flame profile on its exhaust ports', () => {
  assert.ok(FLAME_PROFILES.porsche && FLAME_PROFILES.g63);
  for (const id of ['porsche', 'g63']) {
    const profile = FLAME_PROFILES[id];
    assert.equal(profile.ports, EXHAUST_PORTS[id]);
    for (const key of ['color', 'coreColor', 'endColor']) {
      assert.ok(profile[key].every((value) => value >= 0 && value <= 1));
    }
    assert.ok(profile.lifeSeconds[0] > 0 && profile.lifeSeconds[0] < profile.lifeSeconds[1]);
    assert.ok(profile.burst[0] > 0 && profile.burst[0] <= profile.burst[1]);
  }
  const { porsche, g63 } = FLAME_PROFILES;
  assert.ok(g63.endSize > porsche.endSize, 'G63 throws a larger flame');
  assert.ok(g63.startSize > porsche.startSize);
  assert.ok(g63.lifeSeconds[1] > porsche.lifeSeconds[1]);
  assert.equal(flameProfileFor('unknown'), porsche);
});

test('backfire fires on high-rev lift-off and upshift, not on gentle driving', () => {
  const profile = FLAME_PROFILES.porsche;
  const highRev = { throttle: 1, rpm: 6800, speedKmh: 110 };
  assert.equal(backfireKind(highRev, { throttle: 0, rpm: 6500, speedKmh: 110 }, profile), 'lift');
  assert.equal(backfireKind(highRev, { throttle: 0.05, rpm: 6500, speedKmh: 110 }, profile), 'lift');
  assert.equal(backfireKind(highRev, { throttle: 0.6, rpm: 6500, speedKmh: 110 }, profile), null);
  assert.equal(backfireKind(highRev, highRev, profile), null);
  assert.equal(
    backfireKind({ throttle: 1, rpm: 1500, speedKmh: 8 }, { throttle: 0, rpm: 900, speedKmh: 8 }, profile),
    null,
    'gentle low-rev lift-off is quiet',
  );

  const beforeShift = { throttle: 1, rpm: engineRpm(59.8, 1), speedKmh: 59.8 };
  const afterShift = { throttle: 1, rpm: engineRpm(60.4, 1), speedKmh: 60.4 };
  assert.ok(beforeShift.rpm > profile.shiftRpm);
  assert.equal(backfireKind(beforeShift, afterShift, profile), 'upshift');
  assert.equal(backfireKind(beforeShift, { ...afterShift, throttle: 0.3 }, profile), null);
  assert.equal(backfireKind(beforeShift, { ...afterShift, throttle: 0.1 }, profile), 'lift');
  assert.equal(backfireKind(null, highRev, profile), null);
});

test('lift-off at speed spews flame particles from the exhaust tips', () => {
  const simulation = createFlameSimulation({ random: () => 0.5 });
  const cruising = { id: 'porsche', ...POSE, speedKmh: 110, throttle: 1, rpm: 6800 };
  drive(simulation, 10, cruising);
  assert.equal(simulation.particles.length, 0, 'no flames while simply holding throttle');
  assert.equal(simulation.pendingCount, 0);

  const lifting = { id: 'porsche', ...POSE, speedKmh: 110, throttle: 0, rpm: 6500 };
  simulation.update(DT, lifting);
  assert.equal(simulation.lastKind, 'lift');
  assert.ok(simulation.lastBurstSize >= FLAME_PROFILES.porsche.burst[0]);
  assert.equal(simulation.pendingCount, simulation.lastBurstSize);

  drive(simulation, 14, lifting);
  assert.ok(simulation.particles.length > 0);
  for (const particle of simulation.particles) {
    assert.ok(particle.age < particle.life);
    assert.ok(particle.alpha > 0);
    assert.ok(particle.size >= particle.startSize - 1e-9);
    const nearest = Math.min(
      ...EXHAUST_PORTS.porsche.map((port) =>
        new Vector3(...port.position).add(POSE.position).distanceTo(particle.position),
      ),
    );
    assert.ok(nearest < 2, `flame is ${nearest} m from the exhaust`);
    assert.ok(particle.velocity.z < 0, 'R34 flames shoot backwards');
  }
});

test('upshift under full throttle triggers a burst and respects the cooldown', () => {
  const simulation = createFlameSimulation({ random: () => 0.5 });
  const lowGear = { id: 'g63', ...POSE, speedKmh: 59.8, throttle: 1, rpm: engineRpm(59.8, 1) };
  drive(simulation, 2, lowGear);
  assert.equal(simulation.lastKind, null);

  const highGear = { id: 'g63', ...POSE, speedKmh: 60.4, throttle: 1, rpm: engineRpm(60.4, 1) };
  simulation.update(DT, highGear);
  assert.equal(simulation.lastKind, 'upshift');
  const burst = simulation.lastBurstSize;
  assert.ok(burst >= FLAME_PROFILES.g63.burst[0]);
  assert.ok(simulation.pendingCount > 0);

  // A second lift-off immediately afterwards waits for the cooldown.
  const lifting = { ...highGear, throttle: 0, rpm: 6600 };
  simulation.update(DT, lifting);
  assert.equal(simulation.pendingCount, burst, 'no new burst during cooldown');
  drive(simulation, 42, lifting);
  assert.equal(simulation.pendingCount, 0);
  assert.equal(simulation.particles.length, 0);

  // Once the cooldown has passed, another high-rev lift-off fires again.
  const revving = { ...highGear, speedKmh: 100, rpm: 6500 };
  drive(simulation, 5, revving);
  simulation.update(DT, { ...revving, throttle: 0, rpm: 6400 });
  assert.equal(simulation.lastKind, 'lift');
  assert.ok(simulation.pendingCount >= FLAME_PROFILES.g63.burst[0]);
});

test('flames expire, clear cancels pending pops, and switching cars resets state', () => {
  const simulation = createFlameSimulation({ random: () => 0.5 });
  const cruising = { id: 'porsche', ...POSE, speedKmh: 110, throttle: 1, rpm: 6800 };
  drive(simulation, 2, cruising);
  simulation.update(DT, { ...cruising, throttle: 0, rpm: 6500 });
  assert.ok(simulation.pendingCount > 0);
  simulation.clear();
  assert.equal(simulation.particles.length, 0);
  assert.equal(simulation.pendingCount, 0);
  assert.equal(simulation.lastKind, null);

  drive(simulation, 2, cruising);
  simulation.update(DT, { ...cruising, throttle: 0, rpm: 6500 });
  drive(simulation, 14, { ...cruising, throttle: 0, rpm: 6500 });
  assert.ok(simulation.particles.some((particle) => particle.age > 0));
  simulation.update(1, { id: 'porsche', ...POSE, speedKmh: 0, throttle: 0, rpm: ENGINE.idleRpm });
  assert.equal(simulation.particles.length, 0);
  assert.equal(simulation.pendingCount, 0);

  drive(simulation, 2, cruising);
  simulation.update(DT, { ...cruising, throttle: 0, rpm: 6500 });
  assert.ok(simulation.pendingCount > 0);
  simulation.update(DT, { ...cruising, id: 'g63' });
  assert.equal(simulation.pendingCount, 0, 'switching cars drops old pops');
});
