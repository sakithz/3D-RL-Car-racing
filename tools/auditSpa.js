import { readFile } from 'node:fs/promises';
import R from '@dimforge/rapier3d-compat';
import { TRACK } from '../src/config.js';
import { addSpa } from '../src/physics/carSurfaces.js';
import { createWorldOwner } from '../src/physics/worldOwner.js';
import { loadCollisionScene } from '../tests/helpers/loadCollisionScene.js';
import { measureRoadScale } from './lib/measureRoadScale.js';
import { collectTriangles } from '../src/physics/collisionTest/surfaceQuery.js';

await R.init();
const scene = await loadCollisionScene();
const scale = TRACK.metresPerSourceUnit;
const roads = collectTriangles(scene).filter(t => t.group === 'road')
  .map(({ a, b, c }) => [a, b, c].map(p => p.map(n => n / scale)));
const measurement = measureRoadScale(roads, { includeRoute: true });
const route = measurement.route.map(([x,z]) => [x * scale, z * scale]);
const owner = createWorldOwner(R, { x: 0, y: -9.81, z: 0 });
const { world } = owner;
const { groundSurfaces } = addSpa(world, scene);
function height(x, z) {
  const ray = new R.Ray({ x, y: 2000, z }, { x: 0, y: -1, z: 0 });
  const hit = world.castRay(ray, 4000, true, undefined, undefined, undefined, undefined,
    collider => groundSurfaces.get(collider.handle) === 'asphalt');
  return hit ? 2000 - hit.timeOfImpact : null;
}
const samples = route.map(([x, z], i) => {
  const before = route.at(i - 1);
  const after = route[(i + 1) % route.length];
  const heading = Math.atan2(after[0] - before[0], after[1] - before[1]);
  const y = height(x, z);
  for (const offset of [2, 1, 0.5]) {
    const dx = offset * Math.cos(heading);
    const dz = -offset * Math.sin(heading);
    const a = height(x - dx, z - dz);
    const b = height(x + dx, z + dz);
    if (a != null && b != null) {
      return { x, z, y, offset, bankDeg: Math.atan2(b - a, 2 * offset) * 180 / Math.PI };
    }
  }
  // On a narrow edge use the local plane normal when paired probes miss.
  const ray = new R.Ray({ x, y: 2000, z }, { x: 0, y: -1, z: 0 });
  const hit = world.castRayAndGetNormal(ray, 4000, true, undefined, undefined, undefined, undefined,
    collider => groundSurfaces.get(collider.handle) === 'asphalt');
  const n = hit?.normal;
  const slope = n && n.y > 0.1 ? (n.z * Math.sin(heading) - n.x * Math.cos(heading)) / n.y : null;
  return { x, z, y, offset: 0, bankDeg: slope == null ? null : Math.atan(slope) * 180 / Math.PI };
});
if (process.argv.includes('--lamps')) {
  // Fixed visual fixtures beyond the asphalt. Alternate verges every ~36 m.
  const lamps = [];
  for (let i = 0; i < samples.length; i += 5) {
    const { x, z, y } = samples[i];
    const prev = samples.at(i - 1);
    const next = samples[(i + 1) % samples.length];
    const yaw = Math.atan2(next.x - prev.x, next.z - prev.z);
    const side = i % 10 === 0 ? 1 : -1;
    for (let d = 6; d <= 20; d++) {
      const px = x + side * d * Math.cos(yaw);
      const pz = z - side * d * Math.sin(yaw);
      if (height(px, pz) != null || height((px - x) * (d - 1) / d + x, (pz - z) * (d - 1) / d + z) != null) continue;
      lamps.push([px, y, pz, yaw + (side === 1 ? Math.PI : 0)].map(v => +v.toFixed(3)));
      break;
    }
  }
  console.log('[\n' + lamps.map(row => '  ' + JSON.stringify(row)).join(',\n') + '\n]');
}
owner.dispose();
const heights = samples.map(p => p.y).filter(Number.isFinite);
const banks = samples.map(p => p.bankDeg).filter(Number.isFinite);
const lapM = measurement.lapLengthChord * scale;
const length3dM = samples.reduce((sum, p, i) => {
  const q = samples.at(i - 1);
  return sum + Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}, 0);
const report = {
  planM: lapM, length3dM, fia1992M: 6974, lapDifferenceM: length3dM - 6974,
  widthMedianM: measurement.roadWidth.median * scale, heightRangeM: Math.max(...heights) - Math.min(...heights),
  stations: samples.length, missingCentre: samples.length - heights.length, missingBank: samples.length - banks.length,
  normalFallback: samples.filter(p => p.offset === 0).length,
  bankRangeDeg: [Math.min(...banks), Math.max(...banks)], surveyedBank: false,
};
if (process.argv.includes('--profile')) report.samples = samples;
if (process.argv.includes('--public')) {
  const telemetry = 'https://api.openf1.org/v1/car_data?session_key=9141&driver_number=1&date%3E=2023-07-30T13:58:24.624Z&date%3C=2023-07-30T14:00:20.506Z';
  const track = 'https://raw.githubusercontent.com/TUMFTM/racetrack-database/master/tracks/Spa.csv';
  const load = async (url, file) => {
    if (file) return readFile(file, 'utf8');
    const response = await fetch(url);
    if (!response.ok) throw Error(url + ' ' + response.status);
    return response.text();
  };
  const index = process.argv.indexOf('--public');
  const lap = JSON.parse(await load(telemetry, process.argv[index + 1]));
  const widths = (await load(track, process.argv[index + 2])).trim().split('\n').slice(1).map(row => {
    const [, , a, b] = row.split(',').map(Number);
    return a + b;
  }).sort((a,b) => a - b);
  let distanceM = 0;
  for (let i = 1; i < lap.length; i++) {
    const seconds = (Date.parse(lap[i].date) - Date.parse(lap[i - 1].date)) / 1000;
    if (!(seconds > 0 && seconds < 2)) throw Error('Invalid telemetry interval');
    distanceM += seconds * (lap[i].speed + lap[i - 1].speed) / 7.2;
  }
  if (lap.length < 2 || !Number.isFinite(distanceM) || !widths.every(Number.isFinite)) throw Error('Invalid reference');
  report.modernComparison = { openF1Samples: lap.length, distanceM, modernLapM: 7004, tumMedianWidthM: widths[Math.floor(widths.length / 2)] };
}
if (!process.argv.includes('--lamps')) console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(3) : v, 2));
