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
  const gear = element('hud-gear');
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
    update({ speedKmh, throttle = 0, rpm = engineRpm(speedKmh, throttle), lap: lapNumber, currentLapTime, lastLapTime, bestLapTime, wrongWay }) {
      if (speed) speed.textContent = String(Math.round(Math.abs(speedKmh)));
      speedDial?.set(Math.abs(speedKmh));
      rpmDial?.set(rpm);
      if (gear) gear.textContent = String(gearFor(speedKmh));
      if (lap) lap.textContent = String(lapNumber);
      if (lapTime) lapTime.textContent = formatLapTime(currentLapTime);
      if (lastLap) lastLap.textContent = formatLapTime(lastLapTime);
      if (bestLap) bestLap.textContent = formatLapTime(bestLapTime);
      if (warning) warning.hidden = !wrongWay;
    },
  };
}
