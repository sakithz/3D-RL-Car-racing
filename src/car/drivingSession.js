import R from '@dimforge/rapier3d-compat';
import { GridHelper, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three';
import { PHYSICS, TRACK } from '../config.js';
import { createDrivingInput } from '../input/drivingInput.js';
import { addPlane, addSpa } from '../physics/carSurfaces.js';
import { createVehicle } from '../physics/vehicle.js';
import { createCentreline, createCheckpoints, createLapTracker } from '../track/checkpoints.js';
import { createGroundSampler } from '../track/groundSampler.js';
import { createChaseCamera } from '../ui/chaseCamera.js';
import { createHud } from '../ui/hud.js';
import { loadCarModel } from './model.js';
import { LAP_WAYPOINTS } from '../../tools/lib/lapWaypoints.js';

const CHECKPOINT_COUNT = 16;
const MAX_STEPS_PER_FRAME = 5;
const SETTLE_STEPS = 120;

function forwardOf(car) {
  const q = car.body.rotation();
  return {
    x: 2 * (q.x * q.z + q.w * q.y),
    z: 1 - 2 * (q.x * q.x + q.y * q.y),
  };
}

function carPose(car) {
  const translation = car.body.translation();
  const forward = forwardOf(car);
  return {
    x: translation.x,
    y: translation.y,
    z: translation.z,
    yaw: Math.atan2(forward.x, forward.z),
  };
}

function forwardSpeed(car) {
  const velocity = car.body.linvel();
  const forward = forwardOf(car);
  return velocity.x * forward.x + velocity.z * forward.z;
}

function toVehicleControls(controls, car) {
  const state = { steering: controls.steer, throttle: 0, brake: 0 };
  if (controls.handbrake) {
    state.brake = 1;
  } else if (controls.brake > 0) {
    if (forwardSpeed(car) > 0.5) state.brake = controls.brake;
    else state.throttle = -controls.brake;
  } else if (controls.throttle > 0) {
    state.throttle = controls.throttle;
  }
  return state;
}

/**
 * Interactive driving session: Rapier vehicle, keyboard/gamepad input,
 * chase camera, HUD and lap timing.
 */
export async function startDrivingSession(viewer, { collision = null, carId = 'r34' } = {}) {
  await R.init();
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  const spawn = collision ? addSpa(world, collision) : addPlane(world);

  if (!collision) {
    const floor = new Mesh(new PlaneGeometry(500, 500), new MeshStandardMaterial({ color: 0x46505b }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.005;
    viewer.scene.add(floor, new GridHelper(500, 200, 0x8494a7, 0x596877));
  }

  const car = createVehicle(world, carId, spawn);
  const carView = await loadCarModel(car);
  viewer.scene.add(carView.root);

  for (let i = 0; i < SETTLE_STEPS; i++) {
    car.update({ brake: 1 });
    world.step();
  }
  carView.sync();

  const centreline = createCentreline(
    LAP_WAYPOINTS.map(([x, z]) => [x * TRACK.metresPerSourceUnit, z * TRACK.metresPerSourceUnit]),
  );
  const checkpoints = createCheckpoints(centreline, CHECKPOINT_COUNT);
  const tracker = collision ? createLapTracker(centreline, checkpoints) : null;
  const groundSampler = collision ? createGroundSampler(collision) : null;

  const chase = createChaseCamera(viewer.camera);
  const input = createDrivingInput();
  const hud = createHud();
  hud.show();

  const carPosition = new Vector3();
  const stepSeconds = PHYSICS.timeStepSeconds;
  let simTime = 0;
  let accumulator = 0;
  let lapStartTime = 0;
  let lastLapTime = null;
  let bestLapTime = null;
  let wrongWay = false;

  function updateCamera(pose, dt, snap = false) {
    carPosition.set(pose.x, pose.y, pose.z);
    if (snap) chase.snap({ position: carPosition, yaw: pose.yaw });
    else chase.update({ position: carPosition, yaw: pose.yaw }, dt);
  }

  function resetCar() {
    if (tracker) {
      const pose = tracker.resetToLastCheckpoint();
      const hit = groundSampler.findSpawn(pose.position[0], pose.position[1], 32, 4);
      car.reset({
        x: pose.position[0],
        y: hit ? hit.point.y : spawn.y,
        z: pose.position[1],
        yaw: Math.atan2(pose.heading[0], pose.heading[1]),
      });
    } else {
      car.reset();
    }
    wrongWay = false;
    accumulator = 0;
    updateCamera(carPose(car), 0, true);
  }

  let pose = carPose(car);
  updateCamera(pose, 0, true);

  viewer.setFrameCallback((dt) => {
    const controls = input.poll();
    if (controls.reset) resetCar();

    accumulator += dt;
    let steps = 0;
    while (accumulator >= stepSeconds && steps < MAX_STEPS_PER_FRAME) {
      car.update(toVehicleControls(controls, car));
      world.step();
      simTime += stepSeconds;
      pose = carPose(car);
      if (tracker) {
        const result = tracker.update({
          position: [pose.x, pose.z],
          heading: [Math.sin(pose.yaw), Math.cos(pose.yaw)],
          time: simTime,
        });
        wrongWay = result.wrongWay;
        for (const event of result.passed) {
          if (event.type !== 'lap') continue;
          lastLapTime = event.lapTime;
          bestLapTime = bestLapTime == null ? event.lapTime : Math.min(bestLapTime, event.lapTime);
          lapStartTime = simTime;
        }
      }
      accumulator -= stepSeconds;
      steps += 1;
    }
    if (steps === MAX_STEPS_PER_FRAME) accumulator = 0;

    carView.sync();
    updateCamera(pose, dt);
    hud.update({
      speedKmh: Math.abs(forwardSpeed(car)) * 3.6,
      lap: tracker ? tracker.laps.length + 1 : 1,
      currentLapTime: tracker ? simTime - lapStartTime : simTime,
      lastLapTime,
      bestLapTime,
      wrongWay,
    });
  });
}
