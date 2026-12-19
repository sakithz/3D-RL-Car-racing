import { createDriveClock } from '../ai/driveClock.js';
import { createLapSource, progressSample } from '../rl/progress.js';
import { readState } from '../rl/state.js';
import { lapLength, loadCentreline, pointAt } from '../track/centreline.js';
import { bindAiDrive } from '../ui/aiDrive.js';
import { bindGhost } from '../ui/ghostControl.js';
import { createAiProfile } from './aiProfile.js';
import { createStartPlacer } from '../rl/startPose.js';
import { yawOf } from '../rl/state.js';
import { createLapChart } from '../ui/lapChart.js';
import { createWeather, initialConditions } from '../ui/weather.js';
import R from '@dimforge/rapier3d-compat';
import { GridHelper, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { PHYSICS } from '../config.js';
import { createDrivingInput } from '../input/drivingInput.js';
import { addPlane, addSpa } from '../physics/carSurfaces.js';
import { createDrivingPhysics } from '../physics/drivingPhysics.js';
import { createCheckpoints, createLapTracker } from '../track/checkpoints.js';
import { createRoadClosure } from '../track/roadClosure.js';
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

const CHECKPOINT_COUNT = 16;
const TERMINATION_LABELS = Object.freeze({
  rollover: 'Car rolled over',
  damage: 'Vehicle disabled',
  'off-map': 'Off map',
});

function forwardOf(car) {
  const q = car.body.rotation();
  return {
    x: 2 * (q.x * q.z + q.w * q.y),
    z: 1 - 2 * (q.x * q.x + q.y * q.y),
  };
}

function createRaceTracker() {
  const track = { length: lapLength };
  const checkpoints = createCheckpoints(track, CHECKPOINT_COUNT, (_, distance) => {
    const { x, z, headingRad } = pointAt(distance);
    return { position: [x, z], tangent: [Math.sin(headingRad), Math.cos(headingRad)] };
  });
  return createLapTracker(track, checkpoints);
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
  if (collision) viewer.scene.add(createRoadClosure(spawn.closure));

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

  /** Shows the car that `physics.car` now holds: a new body or model needs a new view and a clean slate of effects. */
  function rebindCar() {
    viewer.scene.remove(carView.root);
    car = physics.car;
    carView = bindView(car);
    carView.sync();
    smoke.clear();
    tyreSmoke.clear();
    flames.clear();
    weather.clearSpray();
    tracks.disconnect();
    viewer.scene.add(carView.root);
  }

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
        clock.clearDecision();
        rebindCar();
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

  const tracker = collision ? createRaceTracker() : null;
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
  const progress = collision ? createLapSource() : null;
  const chart = collision ? createLapChart() : null;
  const progressRow = document.getElementById('hud-progress');
  progressRow.hidden = !collision;
  const progressText = progressRow.querySelector('dd');
  const percentage = new Intl.NumberFormat('en', { style: 'percent', minimumFractionDigits: 1 });
  let human;
  let controls;
  const clock = createDriveClock({
    sample: () => ({ state: readState(physics, { simTime, progressM: progress.info.sMax }), progress: progress.info }),
    tick,
    onError: (error) => aiDrive(error),
  });
  const aiProfile = collision ? createAiProfile(physics, weather) : null;
  const placeOnRoad = collision ? createStartPlacer(world, spawn.groundSurfaces) : null;
  /** Puts the car on the road at lap distance `startS`, facing along the track at `speedMps`, as a fresh episode. */
  function placeAtSegment({ startS, speedMps }) {
    physics.restart(placeOnRoad({ startS, lateralOffset: 0, headingOffset: 0 }));
    rebindCar();
    const heading = yawOf(car.body.rotation());
    car.body.setLinvel({ x: speedMps * Math.sin(heading), y: 0, z: speedMps * Math.cos(heading) }, true);
    tracker?.resetToLastCheckpoint();
    wrongWay = false;
    simTime = 0;
    // A car placed on the track is not on the grid: no start lights, and the AI is not held by them.
    countdownStarted = true;
    startSequence.finish();
    clock.recover();
    progress.reset(startS, progressSample(car.body, 0));
    updateCamera(0, true);
  }
  const ghost = collision ? bindGhost({ scene: viewer.scene, collision, carScene: () => models.get(car.id), carId: () => car.id, notify }) : null;
  const aiDrive = collision ? bindAiDrive(clock, notify, aiProfile, { placeAtSegment, progress, ghost }) : null;
  progress?.reset(0, progressSample(car.body, 0));
  let lapStartTime = 0;
  let lastLapTime = null;
  let bestLapTime = null;
  let wrongWay = false;
  // Interventions counted only while AI is driving; the HUD shows the totals and each lap is
  // marked assisted if its own count grew.
  const aiAssists = { autoBrake: 0, recoveries: 0 };
  let lapBaseAssists = { ...aiAssists };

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
    clock.recover();
    if (progress) {
      // A relocation can exceed the lap tracker's local search window.
      const sample = progressSample(car.body, 0);
      const distance = (p) => Math.hypot(p.x - sample.x, p.z - sample.z);
      const nearest = loadCentreline().samples.reduce((a, b) => distance(a) < distance(b) ? a : b);
      progress.reset(nearest.s, sample);
    }
    updateCamera(0, true);
  }

  updateCamera(0, true);

  function tick(ai) {
    carView.capture();
    controls = ai ? { ...ai, steer: ai.steering } : human;
    const autoBrakeBefore = physics.autoBrakeCount;
    const recoveriesBefore = physics.recoveryCount;
    const result = physics.step(ai ?? toVehicleControls(human, car));
    const autoBrake = physics.autoBrakeCount - autoBrakeBefore;
    const recoveries = physics.recoveryCount - recoveriesBefore;
    if (ai) {
      aiAssists.autoBrake += autoBrake;
      aiAssists.recoveries += recoveries;
    }
    // A run without damage (AI drive's default) shows no dents either.
    if (physics.impact && physics.runProfile.damage) carView.bodyDamage.dent(physics.impact);
    if (physics.impact) audio?.impact(physics.impact);
    if (result === 'recovered') {
      resetSession();
      notify(clock.active ? 'Back on track · AI driving' : 'Back on track · Release and press the accelerator');
      return;
    }
    if (result === 'terminated') {
      const reason = TERMINATION_LABELS[physics.termination] ?? 'Episode ended';
      aiDrive?.stop(`AI ended · ${reason} · Human control`);
      return;
    }
    if (result === 'parked') {
      if (simTime > 0) simTime += stepSeconds;
      return;
    }
    if (physics.impact) {
      const { type, speed } = physics.impact;
      const label = { lamp: 'Lamp post', tyres: 'Tyre barrier', trees: 'Tree line', wall: 'Wall', guardrail: 'Guardrail', landing: 'Hard landing' };
      notify(label[type] + ' · ' + Math.round(speed * 3.6) + ' km/h impact · Shift+R to repair');
    }
    tracks.update(car);
    weather.sampleWater();
    simTime += stepSeconds;
    chart?.driving(Boolean(ai));
    progress?.getProgress(progressSample(car.body, stepSeconds));
    aiDrive?.update();
    if (ai) ghost?.tick();
    if (tracker) {
      const result = tracker.update({ progressInfo: progress.info, time: simTime });
      wrongWay = result.wrongWay;
      for (const event of result.passed) {
        if (event.type === 'checkpoint') physics.checkpoint();
        if (event.type !== 'lap') continue;
        const assisted = aiAssists.autoBrake > lapBaseAssists.autoBrake
          || aiAssists.recoveries > lapBaseAssists.recoveries;
        lapBaseAssists = { ...aiAssists };
        chart.finish(event.lapTime, assisted);
        lastLapTime = event.lapTime;
        bestLapTime = bestLapTime == null ? event.lapTime : Math.min(bestLapTime, event.lapTime);
        lapStartTime = simTime;
      }
    }
  }

  viewer.setFrameCallback(async (dt, _time, elapsed) => {
    const start = countdownStarted ? startSequence.update(dt) : { phase: 'red', lit: 0, locked: true };
    startGantry.update(start);
    if (start.phase === 'green' && !goShown) {
      goShown = true;
      if (goMessage) goMessage.hidden = false;
    } else if (start.phase === 'done' && goShown) {
      goShown = false;
      if (goMessage) goMessage.hidden = true;
    }

    human = input.poll();
    if (start.locked) {
      human = { ...human, steer: 0, throttle: 0, brake: 0, handbrake: false, boost: false };
    }
    if (human.reset) {
      if (human.repair) {
        physics.repair();
        carView.bodyDamage.repair();
        notify('Vehicle repaired');
      }
      physics.relocate();
      resetSession();
    }

    if (!clock.active || start.locked || !controls) controls = human;
    const interpolation = await clock.advance(elapsed, start.locked);
    if (tracker) {
      const fraction = tracker.progress / lapLength - tracker.laps.length;
      progressText.textContent = percentage.format(Math.max(0, fraction));
    }

    carView.bodyDamage.flush();
    carView.sync(interpolation);
    ghost?.sync();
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
      autoBrakeCount: aiAssists.autoBrake,
      recoveryCount: aiAssists.recoveries,
    });
  });

  return {
    begin() {
      countdownStarted = true;
    },
  };
}
