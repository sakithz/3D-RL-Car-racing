// runLap({ scene, targetSpeed: 16, lamps: true }) on Spa, Porsche, zero failures or impacts.
export const LAP_BOT = Object.freeze({ driver: 'Lap bot', seconds: 413.1166666666196 });
const STORAGE_KEY = 'spa.laps.v1';
const DRIVERS = new Set(['Human', 'AI', 'Human + AI']);

function validLap(lap) {
  return DRIVERS.has(lap?.driver) && Number.isFinite(lap.seconds) && lap.seconds > 0;
}

export function createLapHistory(storage = () => window.localStorage) {
  let laps = [];
  try {
    const saved = JSON.parse(storage().getItem(STORAGE_KEY));
    if (Array.isArray(saved)) laps = saved.filter(validLap);
  } catch { /* Private browsing or invalid JSON. */ }

  const drivers = new Set();
  return {
    get laps() { return [LAP_BOT, ...laps]; },
    driving(ai) { drivers.add(ai ? 'AI' : 'Human'); },
    finish(seconds) {
      const driver = drivers.size > 1 ? 'Human + AI' : drivers.values().next().value;
      drivers.clear();
      if (!validLap({ driver, seconds })) return;
      laps.push({ driver, seconds });
      try {
        storage().setItem(STORAGE_KEY, JSON.stringify([LAP_BOT, ...laps]));
      } catch { /* Keep this session's laps in memory when storage is unavailable or full. */ }
    },
  };
}
