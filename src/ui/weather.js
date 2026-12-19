import { createWaterTracks } from './waterTracks.js';
import { roadWater } from './roadWater.js';
import { createTyreSpray } from './tyreSpray.js';
import {
  BoxGeometry, BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, FogExp2, InstancedMesh,
  LineBasicMaterial, LineSegments, Matrix4, MeshBasicMaterial, MeshStandardMaterial,
  PointLight, Quaternion, Vector3,
} from 'three';
import { lampPost, planeLamps, spaLamps } from '../track/roadLamps.js';

export const climates = {
  clear: { wetness: 0, ambientC: 20, fog: 0.0008, rain: 0, light: 1, sky: 0x9fc4e8 },
  overcast: { wetness: 0, ambientC: 16, fog: 0.002, rain: 0, light: 0.6, sky: 0xa1aeba },
  fog: { wetness: 0.2, ambientC: 9, fog: 0.016, rain: 0, light: 0.5, sky: 0xb7c3cb },
  rain: { wetness: 0.7, ambientC: 12, fog: 0.006, rain: 850, light: 0.45, sky: 0x8699ae },
  storm: { wetness: 1, ambientC: 8, fog: 0.012, rain: 1900, light: 0.25, sky: 0x596d83 },
};

function roadLights(scene, track, lampSystem = null) {
  const places = track ? spaLamps : planeLamps;
  const steel = new MeshStandardMaterial({ color: 0x687481 });
  const lens = new MeshBasicMaterial({ color: 0xffedbd });
  const parts = [
    { size: lampPost.size, offset: [0, lampPost.centreY, 0], material: steel },
    { size: [3.1, 0.14, 0.18], offset: [1.5, 8, 0], material: steel },
    { size: [1.45, 0.15, 0.55], offset: [3, 7.9, 0], material: lens },
  ];
  const meshes = parts.map(({ size, material }) => {
    const mesh = new InstancedMesh(new BoxGeometry(...size), material, places.length);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  });
  const position = new Vector3();
  const partPosition = new Vector3();
  const quaternion = new Quaternion();
  const scale = new Vector3(1, 1, 1);
  const matrix = new Matrix4();
  function writeLamp(i, x, y, z, qx, qy, qz, qw) {
    position.set(x, y, z);
    quaternion.set(qx, qy, qz, qw);
    parts.forEach((part, p) => {
      partPosition.set(...part.offset).applyQuaternion(quaternion).add(position);
      matrix.compose(partPosition, quaternion, scale);
      meshes[p].setMatrixAt(i, matrix);
    });
  }
  places.forEach(([x, y, z, angle], i) => {
    writeLamp(i, x, y, z, 0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
  });
  for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
  const bulbs = places.map(([x, y, z, a]) => new Vector3(x + 3 * Math.cos(a), y + 7.7, z - 3 * Math.sin(a)));
  const bulbPosition = new Vector3();
  const header = new Vector3();
  // Reuse lights near the vehicle to keep the shader cost independent of lap length.
  const pool = Array.from({ length: 4 }, () => new PointLight(0xffdba6, 0, 30, 2));
  scene.add(...pool);
  const live = [];
  function syncDamaged() {
    if (!lampSystem) return false;
    let changed = false;
    for (let i = 0; i < places.length; i++) {
      const state = lampSystem.lamps[i];
      if (!state.broken && state.health === 100) continue;
      const pose = lampSystem.pose(i);
      writeLamp(i, pose.x, pose.y, pose.z, pose.qx, pose.qy, pose.qz, pose.qw);
      quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw);
      bulbPosition.set(pose.x, pose.y, pose.z);
      header.set(3, 7.7, 0).applyQuaternion(quaternion).add(bulbPosition);
      bulbs[i].copy(header);
      changed = true;
    }
    if (changed) for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    return changed;
  }
  return (vehiclePosition, lit) => {
    syncDamaged();
    lens.color.setHex(lit ? 0xffedbd : 0xa2abb2);
    live.length = 0;
    if (lit) {
      for (let i = 0; i < bulbs.length; i++) {
        if (!lampSystem?.lamps[i]?.broken) live.push(bulbs[i]);
      }
      live.sort((a, b) => a.distanceToSquared(vehiclePosition) - b.distanceToSquared(vehiclePosition));
    }
    pool.forEach((lamp, i) => {
      lamp.visible = lit;
      if (!lit || !live[i]) {
        lamp.intensity = 0;
        return;
      }
      lamp.position.copy(live[i]);
      lamp.intensity = 350;
    });
  };
}

function rainfall(scene) {
  const geometry = new BufferGeometry();
  const points = new Float32BufferAttribute(new Float32Array(1900 * 6), 3);
  geometry.setAttribute('position', points);
  const lines = new LineSegments(geometry, new LineBasicMaterial({
    color: 0xcbe5ff, transparent: true, opacity: 0.34, depthWrite: false,
  }));
  lines.frustumCulled = false;
  scene.add(lines);
  let previous = 0;
  return (dt, camera, count, wind, velocity) => {
    lines.visible = count > 0;
    geometry.setDrawRange(0, count * 2);
    const p = points.array;
    for (let i = 0; i < count; i++) {
      const j = i * 6;
      // Refill the whole column when driving into a new area, not just the sky.
      const entering = i >= previous || Math.abs(p[j] - camera.x) > 16 || Math.abs(p[j+2] - camera.z) > 16;
      if (entering || p[j+1] < camera.y - 5) {
        p[j] = camera.x + 32 * Math.random() - 16;
        p[j+1] = camera.y + (entering ? Math.random() * 17 - 5 : 12);
        p[j+2] = camera.z + 32 * Math.random() - 16;
      }
      p[j] += wind * dt;
      p[j+1] -= 19 * dt;
      p[j+3] = p[j] + (velocity.x - wind) * 0.02;
      p[j+4] = p[j+1] + 0.38;
      p[j+5] = p[j+2] + velocity.z * 0.02;
    }
    previous = count;
    points.needsUpdate = count > 0;
  };
}

export function initialConditions(params) {
  const weather = params.get('weather');
  const time = params.get('time');
  const preset = Object.hasOwn(climates, weather) ? climates[weather] : climates.clear;
  return { ambientC: preset.ambientC - (time === 'night' ? 5 : time === 'dusk' ? 2 : 0), wetness: preset.wetness };
}

export function createWeather(viewer, physics, track) {
  const { scene, camera } = viewer;
  const sky = scene.children.find(n => n.isHemisphereLight);
  const sun = scene.children.find(n => n.isDirectionalLight);
  const rain = rainfall(scene);
  const lamps = roadLights(scene, track, physics.lamps);
  const spray = createTyreSpray(scene);
  const tracks = createWaterTracks();
  const water = roadWater(scene, tracks);
  const panel = document.getElementById('conditions');
  const weather = document.getElementById('weather');
  const time = document.getElementById('time-of-day');
  const url = new URL(location.href);
  weather.value = Object.hasOwn(climates, url.searchParams.get('weather')) ? url.searchParams.get('weather') : 'clear';
  time.value = ['dusk', 'night'].includes(url.searchParams.get('time')) ? url.searchParams.get('time') : 'day';
  let climate, lit, precompiled = false;
  // AI drive runs in clear weather unless Realistic mode is on. The player's choice is kept, not changed.
  let forcedClear = false;
  function apply({ updatePhysics = true } = {}) {
    climate = forcedClear ? climates.clear : climates[weather.value];
    const night = time.value === 'night';
    const dusk = time.value === 'dusk';
    lit = night || dusk || climate.rain > 0 || climate === climates.fog;
    // The run profile owns the physics conditions while clear weather is forced.
    if (updatePhysics && !forcedClear) physics.setWeather(initialConditions(new URLSearchParams(location.search)));
    scene.background.setHex(night ? 0x101d35 : dusk ? 0xd79278 : climate.sky);
    scene.fog = new FogExp2(scene.background, Math.max(climate.fog, night ? 0.003 : 0));
    sky.color.setHex(night ? 0x99bbff : dusk ? 0xffe1d3 : 0xffffff);
    sky.intensity = night ? 0.44 : dusk ? 0.75 : 1.4 * Math.sqrt(climate.light);
    sun.color.setHex(night ? 0x9dbaff : dusk ? 0xffaf69 : 0xffffff);
    sun.intensity = (night ? 0.26 : dusk ? 1.1 : 2) * climate.light;
  }
  panel.hidden = false;
  panel.addEventListener('change', event => {
    const current = new URL(location.href);
    current.searchParams.set('weather', weather.value);
    current.searchParams.set('time', time.value);
    history.replaceState(null, '', current);
    apply();
    event.target.blur();
  });
  apply();
  return {
    /** Clear weather for AI drive. The physics conditions are set by the run profile, not here. */
    setForcedClear(on) {
      forcedClear = Boolean(on);
      weather.disabled = forcedClear;
      apply({ updatePhysics: false });
    },
    sampleWater() {
      if (climate.rain) tracks.sample(physics.car);
    },
    clearSpray() {
      spray.clear();
      tracks.clear();
    },
    get wetness() { return climate.wetness; },
    update(dt, view) {
      const canCompile = !precompiled && typeof viewer.renderer.compile === 'function';
      precompiled = true;
      if (canCompile) {
        // Compile both light-count variants once up front so toggling does not hitch.
        lamps(view.root.position, !lit);
        viewer.renderer.compile(scene, camera);
      }
      lamps(view.root.position, lit);
      if (canCompile) viewer.renderer.compile(scene, camera);
      view.lights.setHeadlights(lit, camera.position);
      const amount = climate.rain ? climate.wetness : 0;
      const pixelScale = viewer.renderer.domElement.height * camera.projectionMatrix.elements[5] / 2;
      tracks.update(dt, view.root.position, amount);
      water(dt, amount);
      spray.update(dt, physics.car, amount, pixelScale);
      rain(dt, camera.position, climate.rain, climate.rain > 1000 ? 7 : 2, physics.car.body.linvel());
    },
  };
}
