// Reference laps for the lap chart: clean pure-pursuit Porsche laps on Spa, measured headless with
// runLap in tools/lib/lapRun.js. Each line is labelled with its speed in the chart.
// 20.75 m/s: fastest clean lap found with lamps removed under the training profile. 20.875, 21, 25, 30 and 40 m/s all failed.
// 16 m/s: the original reference, measured with lamp posts on.
export const LAP_REFERENCES = Object.freeze([
  Object.freeze({ speedMs: 20.75, lamps: false, seconds: 323.05000000003486 }),
  Object.freeze({ speedMs: 16, lamps: true, seconds: 413.1166666666196 }),
]);
const STORAGE_KEY = 'spa.laps.v1';
const DRIVERS = new Set(['Human', 'AI', 'Human + AI']);

function validLap(lap) {
  return DRIVERS.has(lap?.driver) && Number.isFinite(lap.seconds) && lap.seconds > 0;
}

/** Player laps only. Older saves that also stored a reference lap load with it dropped. */
export function createLapHistory(storage = () => window.localStorage) {
  let laps = [];
  try {
    const saved = JSON.parse(storage().getItem(STORAGE_KEY));
    if (Array.isArray(saved)) laps = saved.filter(validLap);
  } catch { /* Private browsing or invalid JSON. */ }

  const drivers = new Set();
  return {
    get laps() { return [...laps]; },
    driving(ai) { drivers.add(ai ? 'AI' : 'Human'); },
    finish(seconds) {
      const driver = drivers.size > 1 ? 'Human + AI' : drivers.values().next().value;
      drivers.clear();
      if (!validLap({ driver, seconds })) return;
      laps.push({ driver, seconds });
      try {
        storage().setItem(STORAGE_KEY, JSON.stringify(laps));
      } catch { /* Keep this session's laps in memory when storage is unavailable or full. */ }
    },
  };
}
