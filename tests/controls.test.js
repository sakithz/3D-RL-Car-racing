import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { createDrivingInput } from '../src/input/drivingInput.js';
import { createChaseCamera } from '../src/ui/chaseCamera.js';
import { formatLapTime } from '../src/ui/hud.js';

function fakeTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    dispatch(type, event) {
      for (const handler of listeners.get(type) ?? []) handler(event);
    },
  };
}

test('keyboard and gamepad inputs combine, with reset as a one-poll edge', () => {
  const target = fakeTarget();
  let pad = null;
  const input = createDrivingInput({ target, getGamepads: () => [pad] });

  target.dispatch('keydown', { code: 'ArrowUp', preventDefault() {} });
  target.dispatch('keydown', { code: 'KeyD' });
  let controls = input.poll();
  assert.equal(controls.throttle, 1);
  assert.equal(controls.steer, 1);

  pad = {
    connected: true,
    axes: [-1, 0],
    buttons: [
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0.5 },
      { pressed: true, value: 0.75 },
      { pressed: false, value: 0 },
      { pressed: true, value: 1 },
    ],
  };
  controls = input.poll();
  assert.equal(controls.steer, -1);
  assert.equal(controls.throttle, 1);
  assert.equal(controls.brake, 0.5);
  assert.equal(controls.reset, true);
  controls = input.poll();
  assert.equal(controls.reset, false);

  pad = null;
  target.dispatch('keyup', { code: 'ArrowUp' });
  target.dispatch('keyup', { code: 'KeyD' });
  target.dispatch('keydown', { code: 'KeyR' });
  controls = input.poll();
  assert.equal(controls.reset, true);
  assert.equal(controls.throttle, 0);
  assert.equal(input.poll().reset, false);
  input.dispose();
});

test('chase camera snaps behind the car and stays behind it through a bend', () => {
  const camera = new PerspectiveCamera();
  const chase = createChaseCamera(camera);
  const origin = new Vector3(0, 0, 0);
  chase.snap({ position: origin, yaw: 0 });
  assert.ok(camera.position.z < -5);
  assert.ok(camera.position.y > 2);

  const before = camera.position.clone();
  chase.update({ position: origin, yaw: Math.PI / 2 }, 1 / 60);
  assert.ok(camera.position.distanceTo(before) > 0);
  assert.ok(camera.position.distanceTo(before) < 5, 'one frame must not swing the camera far');
  for (let i = 0; i < 240; i++) chase.update({ position: origin, yaw: Math.PI / 2 }, 1 / 60);
  assert.ok(camera.position.x < -7, 'camera must end up behind the car after the bend');
});

test('lap times format as m:ss.mmm', () => {
  assert.equal(formatLapTime(0), '0:00.000');
  assert.equal(formatLapTime(65.4321), '1:05.432');
  assert.equal(formatLapTime(null), '-');
});

test('tiny gamepad trigger noise does not start a parked car', () => {
  const buttons = Array(8).fill(0.02);
  const input = createDrivingInput({getGamepads: () => [{buttons}]});
  assert.equal(input.poll().throttle, 0);
  assert.equal(input.poll().brake, 0);
});

test('driver camera follows the seat and looks down the car forward axis', async () => {
  const { setDriverPose } = await import('../src/ui/drivingCamera.js');
  const camera = new PerspectiveCamera();
  for (const id of ['g63', 'porsche']) {
    const root = new PerspectiveCamera();
    root.rotation.y = Math.PI / 2;
    root.position.set(10, 0.5, 20);
    setDriverPose(camera, { root, com: 0.5, id });
    assert.ok(camera.getWorldDirection(new Vector3()).x > 0.98);
    assert.ok(camera.position.y > 1 && camera.position.y < 1.8);
    // With the car turned 90 degrees, its forward axis is world x: the Porsche eye sits inside the cabin, behind the dash.
    if (id === 'porsche') assert.ok(camera.position.x > 9 && camera.position.x < 10.9);
  }
});

test('chase framing stays fixed in reverse and through turns at different refresh rates', () => {
  for (const hz of [24, 60, 90, 144]) {
    const camera = new PerspectiveCamera(58, 16 / 9);
    const chase = createChaseCamera(camera);
    const position = new Vector3();
    chase.snap({ position, yaw: 0 });
    const distance = camera.position.distanceTo(position);
    for (let frame = 1; frame <= hz * 5; frame++) {
      const time = frame / hz;
      position.set(40 * Math.sin(time), 3 * time, -65 * time);
      chase.update({ position, yaw: (time * 3) % (2 * Math.PI) }, 1 / hz);
      assert.ok(Math.abs(camera.position.distanceTo(position) - distance) < 1e-6);
      camera.updateMatrixWorld();
      const screen = position.clone().project(camera);
      assert.ok(Math.abs(screen.x) < 0.01 && Math.abs(screen.y) < 0.65 && screen.z < 1);
    }
  }
});

test('cockpit look can turn all the way round and pitch up or down', async () => {
  const { setDriverPose } = await import('../src/ui/drivingCamera.js');
  const camera = new PerspectiveCamera();
  const root = new PerspectiveCamera();
  root.rotation.y = Math.PI / 2;
  root.position.set(10, 0.5, 20);
  const car = { root, com: 0.5, id: 'porsche' };
  setDriverPose(camera, car, { yaw: 0, pitch: 0 });
  const forward = camera.getWorldDirection(new Vector3());
  setDriverPose(camera, car, { yaw: Math.PI, pitch: 0 });
  const behind = camera.getWorldDirection(new Vector3());
  assert.ok(behind.dot(forward) < -0.98, 'a half turn looks straight back');
  setDriverPose(camera, car, { yaw: 2 * Math.PI, pitch: 0 });
  assert.ok(camera.getWorldDirection(new Vector3()).dot(forward) > 0.999, 'a full turn is back to forward');
  setDriverPose(camera, car, { yaw: 0, pitch: 0.5 });
  const levelY = (() => {
    setDriverPose(camera, car, { yaw: 0, pitch: 0 });
    return camera.getWorldDirection(new Vector3()).y;
  })();
  setDriverPose(camera, car, { yaw: 0, pitch: 0.5 });
  assert.ok(camera.getWorldDirection(new Vector3()).y > levelY + 0.3, 'pitch up looks up');
});

test('Shift+R queues one repair and plain reset preserves damage', () => {
  const target = fakeTarget();
  const input = createDrivingInput({ target, getGamepads: () => [] });
  target.dispatch('keydown', {code: 'KeyR', shiftKey: true});
  const state = input.poll();
  assert.ok(state.reset && state.repair);
  assert.equal(input.poll().repair, false);
  target.dispatch('keyup', {code: 'KeyR'});
  target.dispatch('keydown', {code: 'KeyR'});
  assert.equal(input.poll().repair, false);
  input.dispose();
});

async function cameraRig(t) {
  const { createDrivingCamera } = await import('../src/ui/drivingCamera.js');
  globalThis.window = fakeTarget();
  globalThis.document = {
    ...fakeTarget(),
    getElementById: fakeTarget,
    body: { classList: { toggle() {}, remove() {} } },
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const canvas = {
    ...fakeTarget(), ownerDocument: document, style: {}, clientHeight: 600,
    setPointerCapture() {}, releasePointerCapture() {},
  };
  const camera = new PerspectiveCamera();
  const root = new PerspectiveCamera();
  const update = createDrivingCamera(camera, canvas, () => ({ root, id: 'porsche', com: 0.4, setCockpit() {} }));
  update(0, true);
  return { camera, root, canvas, update };
}

test('manual orbit follows the car through a bend until F restores auto chase', async t => {
  const { camera, root, canvas, update } = await cameraRig(t);
  window.dispatch('keydown', { code: 'KeyT' });
  const chaseOffset = camera.position.clone();
  const pointer = { pointerId: 1, button: 0, clientX: 0, clientY: 0 };
  canvas.dispatch('pointerdown', pointer);
  document.dispatch('pointermove', { ...pointer, clientX: 150 });
  document.dispatch('pointerup', pointer);
  const side = camera.position.clone();
  assert.ok(Math.abs(side.x) > 8);
  root.position.set(18, 2, 30);
  root.rotation.y = Math.PI / 2;
  for (let i = 0; i < 300; i++) update(1 / 60, false, 50);
  assert.ok(root.worldToLocal(camera.position.clone()).distanceTo(side) < 1e-6);
  window.dispatch('keydown', { code: 'KeyF' });
  update(1 / 60);
  assert.ok(root.worldToLocal(camera.position.clone()).distanceTo(chaseOffset) < 1e-6);
});

test('partial gamepad deflection cannot override a full keyboard steering input', () => {
  const target = fakeTarget();
  const input = createDrivingInput({ target, getGamepads: () => [{ axes: [-0.2, 0] }] });
  target.dispatch('keydown', { code: 'KeyD' });
  assert.equal(input.poll().steer, 1);
  target.dispatch('keyup', { code: 'KeyD' });
  assert.ok(input.poll().steer < 0);
  input.dispose();
});

test('auto holds while dragging and parked, then sweeps around the car after release', async t => {
  const { camera, canvas, update } = await cameraRig(t);
  const chase = camera.position.clone();
  const pointer = { pointerId: 1, button: 0, clientX: 0, clientY: 0 };
  canvas.dispatch('pointerdown', pointer);
  document.dispatch('pointermove', { ...pointer, clientX: 300 });
  const front = camera.position.clone();
  assert.ok(front.z > 8);
  for (let i = 0; i < 180; i++) update(1 / 60, false, 40);
  document.dispatch('pointerup', pointer);
  for (let i = 0; i < 180; i++) update(1 / 60, false, 0);
  for (let i = 0; i < 60; i++) update(1 / 60, false, 40);
  assert.ok(camera.position.distanceTo(front) < 1e-6);
  const last = camera.position.clone();
  for (let i = 0; i < 120; i++) {
    update(1 / 60, false, 40);
    assert.ok(last.distanceTo(camera.position) < 0.7);
    assert.ok(camera.position.length() > 8);
    last.copy(camera.position);
  }
  assert.ok(camera.position.distanceTo(chase) < 1e-6);
});

test('cockpit look holds in manual and returns forward in auto', async t => {
  const { camera, canvas, update } = await cameraRig(t);
  window.dispatch('keydown', { code: 'KeyI' });
  window.dispatch('keydown', { code: 'KeyT' });
  update(1 / 60);
  const forward = camera.quaternion.clone();
  canvas.dispatch('pointerdown', { pointerId: 1, clientX: 0, clientY: 0 });
  canvas.dispatch('pointermove', { pointerId: 1, clientX: 300, clientY: 40 });
  canvas.dispatch('pointerup', { pointerId: 1 });
  for (let i = 0; i < 120; i++) update(1 / 30, false, 60);
  assert.ok(camera.quaternion.angleTo(forward) > 1);
  window.dispatch('keydown', { code: 'KeyT' });
  for (let i = 0; i < 120; i++) update(1 / 30, false, 60);
  assert.ok(camera.quaternion.angleTo(forward) < 0.001);
});

test('auto swings around in reverse, holds at rest, then returns on forward travel', async t => {
  const { camera, root, update } = await cameraRig(t);
  const rear = camera.position.clone();
  for (const hz of [30, 60, 144]) {
    const step = speed => {
      const before = camera.position.clone().sub(root.position);
      root.position.z += speed / (3.6 * hz);
      update(1 / hz, false, speed);
      const offset = camera.position.clone().sub(root.position);
      assert.ok(offset.distanceTo(before) < 50 / hz, 'no single-frame flip');
      assert.ok(Math.hypot(offset.x, offset.z) > 8, 'stays outside the car');
      return offset;
    };
    for (let i = 0; i < hz / 10; i++) step(-5);
    assert.ok(step(0).distanceTo(rear) < 1e-6, 'brief rollback ignored');
    for (let i = 0; i < hz * 1.2; i++) step(-12);
    const front = step(0);
    assert.ok(front.z > 8 && front.y > rear.y);
    assert.ok(camera.getWorldDirection(new Vector3()).z < -0.9);
    for (let i = 0; i < hz; i++) step(i % 2 ? -1 : 1);
    assert.ok(step(0).distanceTo(front) < 1e-6);
    for (let i = 0; i < hz * 1.2; i++) step(12);
    assert.ok(step(0).distanceTo(rear) < 1e-6);
  }
});

test('manual holds during reverse and auto resumes facing the reversing direction', async t => {
  const { camera, update } = await cameraRig(t);
  window.dispatch('keydown', { code: 'KeyT' });
  const rear = camera.position.clone();
  for (let i = 0; i < 180; i++) update(1 / 60, false, -10);
  assert.ok(camera.position.distanceTo(rear) < 1e-6);
  window.dispatch('keydown', { code: 'KeyT' });
  for (let i = 0; i < 180; i++) update(1 / 60, false, -10);
  assert.ok(camera.position.z > 8);
  update(0, true);
  assert.ok(camera.position.distanceTo(rear) < 1e-6);
});

test('changing direction mid-swing returns smoothly without completing a full orbit', async t => {
  const { camera, update } = await cameraRig(t);
  const rear = camera.position.clone();
  for (let i = 0; i < 24; i++) update(1 / 60, false, -8);
  assert.ok(Math.abs(camera.position.x) > 4);
  for (let i = 0; i < 90; i++) {
    const last = camera.position.clone();
    update(1 / 60, false, 8);
    assert.ok(camera.position.distanceTo(last) < 0.85);
    assert.ok(camera.position.z < 0);
  }
  assert.ok(camera.position.distanceTo(rear) < 1e-6);
});
