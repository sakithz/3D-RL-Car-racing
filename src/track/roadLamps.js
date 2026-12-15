import stations from '../../assets/processed/road-lamps.json' with { type: 'json' };

// Rendering and collision use the same post centre, cross-section and yaw.
// The visual shaft extends 2 m below the base for slopes; the rigid post
// covers only the exposed shaft so a broken post can fall flat on the ground.
export const lampPost = {
  size: [0.14, 10, 0.14],
  centreY: 3,
  collider: { width: 0.14, height: 8, depth: 0.14, centreY: 4 },
};
export const spaLamps = stations;
export const planeLamps = Array.from({ length: 31 }, (_, i) => [7, 0, (i - 15) * 32, Math.PI]);
