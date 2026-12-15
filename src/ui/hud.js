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

  return {
    show() {
      if (root) root.hidden = false;
    },
    update({ speedKmh, lap: lapNumber, currentLapTime, lastLapTime, bestLapTime, wrongWay }) {
      if (speed) speed.textContent = String(Math.round(Math.abs(speedKmh)));
      if (lap) lap.textContent = String(lapNumber);
      if (lapTime) lapTime.textContent = formatLapTime(currentLapTime);
      if (lastLap) lastLap.textContent = formatLapTime(lastLapTime);
      if (bestLap) bestLap.textContent = formatLapTime(bestLapTime);
      if (warning) warning.hidden = !wrongWay;
    },
  };
}
