import { createDial } from './dial.js';
import { DIAL, ENGINE, engineRpm, gearFor } from '../car/gearbox.js';

/** Formats seconds as m:ss.mmm, or a dash when there is no time yet. */
export function formatLapTime(seconds) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '-';
  const totalMilliseconds = Math.round(seconds * 1000);
  const milliseconds = totalMilliseconds % 1000;
  const totalSeconds = Math.floor(totalMilliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
}

/** Formats the AI assist counters shown in the HUD. */
export function formatAssistCounts({ autoBrake = 0, recoveries = 0 } = {}) {
  return `${autoBrake} auto-brake · ${recoveries} ${recoveries === 1 ? 'recovery' : 'recoveries'}`;
}

function element(id) {
  return document.getElementById(id);
}

/**
 * Simple driving HUD: speed, current lap and lap time, last and best lap,
 * and a wrong-way warning.
 */
export function createHud() {
  const root = element('hud');
  const speed = element('hud-speed-value');
  const lap = element('hud-lap-value');
  const lapTime = element('hud-lap-time-value');
  const lastLap = element('hud-last-lap-value');
  const bestLap = element('hud-best-lap-value');
  const warning = element('hud-wrong-way');
  const damageValue = element('hud-damage');
  const surfaceValue = element('hud-surface');
  const gear = element('hud-gear');
  const throttleBar = element('hud-throttle');
  const brakeBar = element('hud-brake');
  const tyreValue = element('hud-tyres');
  const assistsValue = element('hud-assists-value');
  const speedDial = element('hud-speedo')
    ? createDial(element('hud-speedo'), { max: DIAL.maxSpeedKmh, minor: 10, major: 50, label: 'km/h' })
    : null;
  const rpmDial = element('hud-tacho')
    ? createDial(element('hud-tacho'), {
        max: DIAL.maxRpm,
        minor: 250,
        major: 1000,
        label: 'rpm x1000',
        format: (value) => String(value / 1000),
        redFrom: ENGINE.redlineRpm,
      })
    : null;

  return {
    show() {
      if (root) root.hidden = false;
    },
    update({ speedKmh, gearNumber, tyres, wetness, damage = 0, surfaces = [], throttle = 0, brake = 0, rpm = engineRpm(speedKmh, throttle), lap: lapNumber, currentLapTime, lastLapTime, bestLapTime, wrongWay, autoBrakeCount = 0, recoveryCount = 0 }) {
      if (assistsValue) {
        assistsValue.textContent = formatAssistCounts({ autoBrake: autoBrakeCount, recoveries: recoveryCount });
        assistsValue.style.color = autoBrakeCount || recoveryCount ? '#ffd079' : '';
      }
      if (damageValue) {
        damageValue.textContent = Math.round(damage) + '%';
        damageValue.style.color = damage >= 60 ? '#ff887a' : damage > 0 ? '#ffd079' : '';
      }
      if (surfaceValue) {
        const labels = [...new Set(surfaces.filter(Boolean))];
        surfaceValue.textContent = labels.map(label => label[0].toUpperCase() + label.slice(1)).join(' / ') || 'Air';
      }
      if (speed) speed.textContent = String(Math.round(Math.abs(speedKmh)));
      speedDial?.set(Math.abs(speedKmh));
      rpmDial?.set(rpm);
      if (throttleBar) throttleBar.style.height = Math.round(throttle * 100) + '%';
      if (brakeBar) brakeBar.style.height = Math.round(brake * 100) + '%';
      if (gear) gear.textContent = gearNumber === -1 ? 'R' : String(gearNumber ?? gearFor(speedKmh));
      if (tyreValue && tyres) {
        const hottest = Math.max(...tyres.map(t => t.temperatureC));
        const wear = Math.max(...tyres.map(t => t.wear));
        tyreValue.textContent = (wetness ? 'Wet' : 'Dry') + ' · ' + Math.round(hottest) + '°C · ' + Math.round(wear * 100) + '% worn';
      }
      if (lap) lap.textContent = String(lapNumber);
      if (lapTime) lapTime.textContent = formatLapTime(currentLapTime);
      if (lastLap) lastLap.textContent = formatLapTime(lastLapTime);
      if (bestLap) bestLap.textContent = formatLapTime(bestLapTime);
      if (warning) warning.hidden = !wrongWay;
    },
  };
}
