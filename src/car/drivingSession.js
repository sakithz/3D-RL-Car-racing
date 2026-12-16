import { createWeather, initialConditions } from '../ui/weather.js';
import R from '@dimforge/rapier3d-compat';
import { GridHelper, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { PHYSICS, TRACK } from '../config.js';
import { createDrivingInput } from '../input/drivingInput.js';
import { addPlane, addSpa } from '../physics/carSurfaces.js';
import { createDrivingPhysics } from '../physics/drivingPhysics.js';
import { createCentreline, createCheckpoints, createLapTracker } from '../track/checkpoints.js';
import { createStartLightGantry } from '../track/startLights.js';
import { createStartSequence } from '../track/startSequence.js';
import { createDrivingCamera } from '../ui/drivingCamera.js';
import { createHud } from '../ui/hud.js';
import { revRpm } from './gearbox.js';
import { createTyreTracks } from './tyreTracks.js';
import { createExhaustSmoke } from './exhaustSmoke.js';
import { burnoutLevel } from './burnout.js';
import { tyreSmokeProfileFor } from './tyreSmokeProfile.js';
import { createExhaustFlames } from './exhaustFlames.js';
import { loadCarScene, bindCarModel, disposeCarScene } from './model.js';
import { LAP_WAYPOINTS } from '../../tools/lib/lapWaypoints.js';

const CHECKPOINT_COUNT = 16;
const MAX_STEPS_PER_FRAME = 5;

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

/** Accelerator and brake held together while stopped: hold the car and rev the engine. */
function isRevving(controls, car) {
  return controls.throttle > 0 && controls.brake > 0 && Math.abs(forwardSpeed(car)) < 0.5;
}

function toVehicleControls(controls, car) {
  const state = { steering: controls.steer, throttle: 0, brake: 0 };
  state.burnout = burnoutLevel({ speedKmh: forwardSpeed(car) * 3.6, throttle: controls.throttle, brake: controls.brake, handbrake: controls.handbrake });
  state.handbrake = Boolean(controls.handbrake);
  state.boost = Boolean(controls.boost);
  // A burnout needs the drive step to run: the physics skips a parked car with no throttle.
  if (state.burnout > 0) state.throttle = controls.throttle;
  if (controls.handbrake || isRevving(controls, car)) {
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
export async function startDrivingSession(viewer, { collision = null, carId = 'porsche', carScene = null, audio = null } = {}) {
  await R.init();
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = PHYSICS.timeStepSeconds;
  const spawn = collision ? addSpa(world, collision) : addPlane(world);

  const gantryAheadMetres = 7.5;
  const startGantry = createStartLightGantry(viewer.scene, {
    position: [
      spawn.x + Math.sin(spawn.yaw) * gantryAheadMetres,
      spawn.y,
      spawn.z + Math.cos(spawn.yaw) * gantryAheadMetres,
    ],
    yaw: spawn.yaw,
  });

  if (!collision) {
    const floor = new Mesh(new PlaneGeometry(500, 500), new MeshStandardMaterial({ color: 0x46505b }));
    floor.receiveShadow = true;
    floor.name = 'test-ground';
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.005;
    viewer.scene.add(floor, new GridHelper(500, 200, 0x8494a7, 0x596877));
  }

  const physics = createDrivingPhysics(world, carId, spawn, initialConditions(new URLSearchParams(location.search)));
  const weather = createWeather(viewer, physics, Boolean(collision));
  let car = physics.car;
  const models = new Map([[carId, await (carScene ?? loadCarScene(carId))]]);
  const panels = new Map();
  function bindView(vehicle) {
    if (!panels.has(vehicle.id)) panels.set(vehicle.id, new Map());
    return bindCarModel(models.get(vehicle.id), vehicle, panels.get(vehicle.id));
  }
  let carView = bindView(car);
  carView.sync();
  viewer.scene.add(carView.root);
  const smoke = createExhaustSmoke(viewer);
  const tyreSmoke = createExhaustSmoke(viewer, { capacity: 240 });
  const flames = createExhaustFlames(viewer);
  const tracks = createTyreTracks();
  viewer.scene.add(tracks.mesh);

  const links = document.querySelectorAll('#views a[href^="?car="]');
  function markSelected() {
    for (const link of links) {
      link.setAttribute('aria-current', String(new URL(link.href).searchParams.get('car') === car.id));
    }
  }
  markSelected();
  let loading = false;
  for (const link of links) {
    link.addEventListener('click', async (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const id = new URL(link.href).searchParams.get('car');
      if (loading || id === car.id) return;
      loading = true;
      link.setAttribute('aria-busy', 'true');
      try {
        if (!models.has(id)) models.set(id, await loadCarScene(id));
        car = physics.changeCar(id);
        viewer.scene.remove(carView.root);
        carView = bindView(car);
        carView.sync();
        smoke.clear();
        tyreSmoke.clear();
        flames.clear();
        weather.clearSpray();
        tracks.disconnect();
        viewer.scene.add(carView.root);
        // Only the car on screen keeps its scene in memory; another car reloads when picked again.
        for (const [key, scene] of models) {
          if (key === id) continue;
          disposeCarScene(scene);
          models.delete(key);
        }
        const url = new URL(location.href);
        url.searchParams.set('car', id);
        history.replaceState(null, '', url);
        markSelected();
      } catch (error) {
        console.error(error);
        notify('Could not switch cars. Try again.');
      } finally {
        loading = false;
        link.removeAttribute('aria-busy');
      }
    });
  }

  const centreline = createCentreline(
    LAP_WAYPOINTS.map(([x, z]) => [x * TRACK.metresPerSourceUnit, z * TRACK.metresPerSourceUnit]),
  );
  const checkpoints = createCheckpoints(centreline, CHECKPOINT_COUNT);
  const tracker = collision ? createLapTracker(centreline, checkpoints) : null;
  const updateSun = viewer.enableDrivingShadows();
  const updateCamera = createDrivingCamera(viewer.camera, viewer.renderer.domElement, () => carView);
  const input = createDrivingInput();
  const hud = createHud();
  hud.show();
  const startSequence = createStartSequence();
  const goMessage = document.getElementById('start-go');
  let goShown = false;
  let countdownStarted = false;

  const stepSeconds = PHYSICS.timeStepSeconds;
  let simTime = 0;
  let accumulator = 0;
  let lapStartTime = 0;
  let lastLapTime = null;
  let bestLapTime = null;
  let wrongWay = false;

  const message = document.getElementById('drive-message');
  let hideMessage;
  function notify(text) {
    message.textContent = text;
    message.hidden = false;
    clearTimeout(hideMessage);
    hideMessage = setTimeout(() => {
      message.hidden = true;
    }, 2500);
  }

  function resetSession() {
    carView.capture();
    carView.sync();
    smoke.clear();
    tyreSmoke.clear();
    flames.clear();
    weather.clearSpray();
    tracks.disconnect();
    tracker?.resetToLastCheckpoint();
    wrongWay = false;
    accumulator = 0;
    updateCamera(0, true);
  }

  updateCamera(0, true);

  viewer.setFrameCallback((dt) => {
    const start = countdownStarted ? startSequence.update(dt) : { phase: 'red', lit: 0, locked: true };
    startGantry.update(start);
    if (start.phase === 'green' && !goShown) {
      goShown = true;
      if (goMessage) goMessage.hidden = false;
    } else if (start.phase === 'done' && goShown) {
      goShown = false;
      if (goMessage) goMessage.hidden = true;
    }

    let controls = input.poll();
    if (start.locked) {
      controls = { ...controls, steer: 0, throttle: 0, brake: 0, handbrake: false, boost: false };
    }
    if (controls.reset) {
      if (controls.repair) {
        physics.repair();
        carView.bodyDamage.repair();
        notify('Vehicle repaired');
      }
      physics.relocate();
      resetSession();
    }

    accumulator += dt;
    let steps = 0;
    while (accumulator >= stepSeconds && steps < MAX_STEPS_PER_FRAME) {
      carView.capture();
      const result = physics.step(toVehicleControls(controls, car));
      if (physics.impact) carView.bodyDamage.dent(physics.impact);
      if (physics.impact) audio?.impact(physics.impact);
      if (result === 'recovered') {
        resetSession();
        notify('Back on track · Release and press the accelerator');
        break;
      }
      if (result === 'parked') {
        if (simTime > 0) simTime += stepSeconds;
        accumulator -= stepSeconds;
        steps++;
        continue;
      }
      if (physics.impact) {
        const { type, speed } = physics.impact;
        const label = { lamp: 'Lamp post', tyres: 'Tyre barrier', trees: 'Tree line', wall: 'Wall', guardrail: 'Guardrail', landing: 'Hard landing' };
        notify(label[type] + ' · ' + Math.round(speed * 3.6) + ' km/h impact · Shift+R to repair');
      }
      tracks.update(car);
      weather.sampleWater();
      simTime += stepSeconds;
      const pose = carPose(car);
      if (tracker) {
        const result = tracker.update({
          position: [pose.x, pose.z],
          heading: [Math.sin(pose.yaw), Math.cos(pose.yaw)],
          time: simTime,
        });
        wrongWay = result.wrongWay;
        for (const event of result.passed) {
          if (event.type === 'checkpoint') physics.checkpoint();
          if (event.type !== 'lap') continue;
          lastLapTime = event.lapTime;
          bestLapTime = bestLapTime == null ? event.lapTime : Math.min(bestLapTime, event.lapTime);
          lapStartTime = simTime;
        }
      }
      accumulator -= stepSeconds;
      steps += 1;
    }
    if (steps === MAX_STEPS_PER_FRAME) accumulator %= stepSeconds;

    carView.bodyDamage.flush();
    carView.sync(accumulator / stepSeconds);
    const forward = forwardSpeed(car);
    const speedKmh = Math.abs(forward) * 3.6;
    const rpm = isRevving(controls, car) ? revRpm(controls.throttle) : car.powertrain.state.rpm;
    audio?.update({
      carId: car.id,
      rpm,
      speedKmh,
      throttle: controls.throttle,
      surfaces: car.surfaces,
      sideImpulses: [0, 1, 2, 3].map((i) => car.controller.wheelSideImpulse(i)),
    });
    const exhaustState = {
      id: car.id,
      position: carView.root.position,
      quaternion: carView.root.quaternion,
      velocity: car.body.linvel(),
      speedKmh,
      throttle: controls.throttle,
      rpm,
    };
    smoke.update(dt, exhaustState);
    const burn = burnoutLevel({ speedKmh, throttle: controls.throttle, brake: controls.brake, handbrake: controls.handbrake });
    tyreSmoke.update(dt, { ...exhaustState, profile: tyreSmokeProfileFor(car.spec), load: burn });
    tracks.burnout(car, burn, carView.root.quaternion);
    flames.update(dt, exhaustState);
    carView.lights.update(
      {
        brake: controls.brake > 0,
        handbrake: controls.handbrake,
        steer: controls.steer,
        speed: forward,
        yawRate: car.body.angvel().y,
      },
      dt,
    );
    updateSun(carView.root.position);
    updateCamera(dt, false, forward * 3.6);
    weather.update(dt, carView);
    hud.update({
      damage: physics.damage,
      gearNumber: car.powertrain.state.gear,
      tyres: car.tyres,
      wetness: weather.wetness,
      surfaces: car.surfaces,
      speedKmh,
      throttle: controls.throttle,
      brake: controls.brake,
      rpm,
      lap: tracker ? tracker.laps.length + 1 : 1,
      currentLapTime: tracker ? simTime - lapStartTime : simTime,
      lastLapTime,
      bestLapTime,
      wrongWay,
    });
  });

  return {
    begin() {
      countdownStarted = true;
    },
  };
}
