/**
 * Hand-picked points along the kerbed lap, in world X/Z (source file units).
 *
 * They were placed by eye on a top-down render of the road and listed in
 * travel order, starting on the long straight and ending just before it again.
 * The route finder snaps each one to the nearest road cell and joins them
 * along the middle of the road, so they only need to be roughly right.
 *
 * This is a measuring aid, not a track definition. It is NOT the race line,
 * the checkpoints or the official centre line.
 */
export const LAP_WAYPOINTS = [
  [4010, 3370],
  [3320, 5300],
  [3090, 5330],
  [2890, 5460],
  [2770, 5700],
  [2590, 6020],
  [2450, 6150],
  [750, 6180],
  [480, 5880],
  [1040, 5630],
  [1760, 5420],
  [1960, 4520],
  [2590, 3030],
  [2190, 2390],
  [1680, 2160],
  [180, 3030],
  [-450, 3330],
  [-970, 2910],
  [-1320, 2690],
  [-2410, 3150],
  [-2760, 3050],
  [-3010, 2220],
  [-2700, 1700],
  [-1950, 1300],
  [-970, 1120],
  [350, 1270],
  [1330, 950],
  [2190, 320],
  [2540, -1120],
  [3000, -1930],
  [3400, -2680],
  [3750, -3280],
  [3810, -4690],
  [3890, -5500],
  [4040, -5270],
  [4210, -4920],
  [4440, -4460],
  [4670, -4000],
  [4790, -3430],
  [4900, -2390],
  [5070, -1520],
  [4840, -660],
  [4840, 780],
];
