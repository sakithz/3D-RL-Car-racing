import stations from '../../assets/processed/road-lamps.json' with { type: 'json' };

// Rendering and collision use the same post centre, cross-section and yaw.
export const lampPost = { size: [0.14, 10, 0.14], centreY: 3 };
export const spaLamps = stations;
export const planeLamps = Array.from({ length: 31 }, (_, i) => [7, 0, (i - 15) * 32, Math.PI]);
