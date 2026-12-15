import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCentreline,
  createCheckpoints,
  createLapTracker,
  poseAt,
  projectOntoCentreline,
} from '../src/track/checkpoints.js';
import { LAP_WAYPOINTS } from '../tools/lib/lapWaypoints.js';

const RADIUS = 100;
const SEGMENTS = 360;
const GATES = 12;
const SPEED = 20; // units per second
const DT = 1 / 60;

function circle() {
  const points = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const angle = (i / SEGMENTS) * Math.PI * 2;
    points.push([RADIUS * Math.cos(angle), RADIUS * Math.sin(angle)]);
  }
  return createCentreline(points);
}

/** Drives the car along the centreline for `seconds`, returning the tracker. */
function drive(tracker, centreline, { from = 0, seconds, speed = SPEED, startTime = 0 }) {
  let distance = from;
  let time = startTime;
  const steps = Math.round(seconds / DT);
  for (let step = 0; step < steps; step++) {
    distance += speed * DT;
    time += DT;
    const { position, tangent } = poseAt(centreline, distance);
    tracker.update({ position, heading: tangent, time });
  }
  return { distance, time };
}

test('centreline length matches a circle and projection finds the nearest point', () => {
  const centreline = circle();
  const expected = 2 * Math.PI * RADIUS;
  assert.ok(Math.abs(centreline.length - expected) < 0.5);

  const hit = projectOntoCentreline(centreline, [0, RADIUS + 3]);
  assert.ok(Math.abs(hit.offset - 3) < 1e-6);
  const quarter = (expected / 4);
  assert.ok(Math.abs(hit.distance - quarter) < 1, `distance ${hit.distance} vs ${quarter}`);
});

test('checkpoints are evenly spaced and checkpoint 0 is on the start line', () => {
  const centreline = circle();
  const gates = createCheckpoints(centreline, GATES);
  assert.equal(gates.length, GATES);
  assert.equal(gates[0].distance, 0);
  assert.ok(Math.abs(gates[0].position[0] - RADIUS) < 1e-9 && Math.abs(gates[0].position[1]) < 1e-9);
  const spacing = centreline.length / GATES;
  for (let i = 1; i < GATES; i++) {
    assert.ok(Math.abs(gates[i].distance - i * spacing) < 1e-9);
  }
});

test('a forward lap passes every checkpoint in order and logs one lap', () => {
  const centreline = circle();
  const checkpoints = createCheckpoints(centreline, GATES);
  const tracker = createLapTracker(centreline, checkpoints);

  const lapSeconds = centreline.length / SPEED;
  drive(tracker, centreline, { seconds: lapSeconds + 1 });

  const gateOrder = tracker.log.filter((e) => e.type === 'checkpoint').map((e) => e.gate);
  // Gates 1..11 then the finish (0), then the gates again from 1 on the next lap.
  assert.deepEqual(gateOrder.slice(0, GATES), [...Array.from({ length: GATES - 1 }, (_, i) => i + 1), 0]);
  assert.equal(tracker.laps.length, 1);
  assert.ok(Math.abs(tracker.laps[0].time - lapSeconds) < 0.1, `lap time ${tracker.laps[0].time}`);
  assert.equal(tracker.wrongWay, false);
});

test('a second lap is logged with its own time', () => {
  const centreline = circle();
  const checkpoints = createCheckpoints(centreline, GATES);
  const tracker = createLapTracker(centreline, checkpoints);

  const lapSeconds = centreline.length / SPEED;
  drive(tracker, centreline, { seconds: 2 * lapSeconds + 1 });

  assert.equal(tracker.laps.length, 2);
  assert.deepEqual(tracker.laps.map((lap) => lap.lap), [1, 2]);
  assert.ok(Math.abs(tracker.laps[1].time - lapSeconds) < 0.1);
});

test('driving backwards passes no checkpoints and flags wrong way', () => {
  const centreline = circle();
  const checkpoints = createCheckpoints(centreline, GATES);
  const tracker = createLapTracker(centreline, checkpoints);

  let time = 0;
  for (let step = 0; step < 600; step++) {
    time += DT;
    const { position, tangent } = poseAt(centreline, -SPEED * time);
    const reversed = tangent.map((v) => -v);
    tracker.update({ position, heading: reversed, time });
  }
  assert.equal(tracker.log.length, 0);
  assert.equal(tracker.laps.length, 0);
  assert.equal(tracker.wrongWay, true);
});

test('wrong-way flag clears when the car faces forward again', () => {
  const centreline = circle();
  const tracker = createLapTracker(centreline, createCheckpoints(centreline, GATES));
  const { position, tangent } = poseAt(centreline, 10);
  tracker.update({ position, heading: tangent.map((v) => -v), time: 0.1 });
  assert.equal(tracker.wrongWay, true);
  tracker.update({ position, heading: tangent, time: 0.2 });
  assert.equal(tracker.wrongWay, false);
});

test('reset returns the car to the last checkpoint it passed, without counting anything twice', () => {
  const centreline = circle();
  const checkpoints = createCheckpoints(centreline, GATES);
  const tracker = createLapTracker(centreline, checkpoints);

  // Drive past checkpoints 1, 2 and 3, then a little way into the next section.
  const stop = checkpoints[3].distance + 5;
  drive(tracker, centreline, { seconds: stop / SPEED });
  const passedBefore = tracker.log.filter((e) => e.type === 'checkpoint').map((e) => e.gate);
  assert.deepEqual(passedBefore, [1, 2, 3]);

  const pose = tracker.resetToLastCheckpoint();
  assert.deepEqual(pose.position, checkpoints[3].position);
  assert.deepEqual(pose.heading, checkpoints[3].heading);

  // Driving on from the reset point should pass checkpoint 4 next, not 1 to 3 again.
  const toCheckpoint4 = checkpoints[4].distance - checkpoints[3].distance + 5;
  drive(tracker, centreline, { from: checkpoints[3].distance, seconds: toCheckpoint4 / SPEED, startTime: stop / SPEED });
  const passedAfter = tracker.log.filter((e) => e.type === 'checkpoint').map((e) => e.gate);
  assert.deepEqual(passedAfter, [1, 2, 3, 4]);
});

test('a jump past several checkpoints counts them in order', () => {
  const centreline = circle();
  const checkpoints = createCheckpoints(centreline, GATES);
  const tracker = createLapTracker(centreline, checkpoints);

  const { position, tangent } = poseAt(centreline, checkpoints[4].distance + 1);
  const result = tracker.update({ position, heading: tangent, time: 0.5 });
  assert.deepEqual(result.passed.map((e) => e.gate), [1, 2, 3, 4]);
});

test('hand-placed LAP_WAYPOINTS form a usable closed centreline', () => {
  const centreline = createCentreline(LAP_WAYPOINTS);
  assert.ok(centreline.length > 0);
  const checkpoints = createCheckpoints(centreline, GATES);
  assert.equal(checkpoints.length, GATES);
  const tracker = createLapTracker(centreline, checkpoints);
  const { position, tangent } = poseAt(centreline, 1);
  const result = tracker.update({ position, heading: tangent, time: 0.1 });
  assert.equal(result.wrongWay, false);
});
