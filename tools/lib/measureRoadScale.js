import { distanceToEmpty } from './distanceTransform.js';
import { cellToWorld, createRasterGrid, planBounds, rasterizeTriangle, worldToCell } from './rasterGrid.js';
import { routeAlongCentre, snapToNearestRoad } from './centreRoute.js';
import { LAP_WAYPOINTS } from './lapWaypoints.js';

const CELL_SIZE = 4; // source units per raster cell
const SNAP_RADIUS_CELLS = 30;
/** Edge distance (cells) at which a route step costs its plain length. */
const CENTRING_REFERENCE_CELLS = 7;
/** Chord sampling: measure every Nth path cell to cancel the 8-direction zigzag. */
const CHORD_STEP_CELLS = 10;

function cellColumnRow(grid, index) {
  const column = index % grid.columns;
  return [column, (index - column) / grid.columns];
}

function pathLength(grid, path, step) {
  let length = 0;
  let [previousColumn, previousRow] = cellColumnRow(grid, path[0]);
  for (let i = step; i < path.length + step; i += step) {
    const [column, row] = cellColumnRow(grid, path[Math.min(i, path.length - 1)]);
    length += Math.hypot(column - previousColumn, row - previousRow);
    [previousColumn, previousRow] = [column, row];
  }
  return length * grid.cellSize;
}

function percentile(sortedValues, fraction) {
  return sortedValues[Math.floor(fraction * (sortedValues.length - 1))];
}

/**
 * Measures road width and lap length in source-file units.
 * @param {number[][][]} roadTriangles world-space road triangles
 */
export function measureRoadScale(roadTriangles, { includeRoute = false } = {}) {
  const grid = createRasterGrid(planBounds(roadTriangles), CELL_SIZE);
  for (const triangle of roadTriangles) rasterizeTriangle(grid, triangle);
  const edgeDistance = distanceToEmpty(grid.cells, grid.columns, grid.rows);

  const waypoints = [...LAP_WAYPOINTS, LAP_WAYPOINTS[0]].map(([x, z]) => {
    const [column, row] = worldToCell(grid, x, z);
    return snapToNearestRoad(grid, column, row, SNAP_RADIUS_CELLS);
  });
  if (waypoints.includes(-1)) throw new Error('A lap waypoint is not near any road cell');

  const legs = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const leg = routeAlongCentre(grid, edgeDistance, waypoints[i], waypoints[i + 1], CENTRING_REFERENCE_CELLS);
    if (!leg) throw new Error(`No road route between lap waypoints ${i} and ${i + 1}`);
    legs.push(leg);
  }

  const halfWidths = legs
    .flat()
    .map((index) => edgeDistance[index] * CELL_SIZE)
    .sort((a, b) => a - b);

  return {
    ...(includeRoute && { route: legs.flatMap(leg => leg.slice(0, -1).filter((_, i) => i % CHORD_STEP_CELLS === 0)
      .map(index => cellToWorld(grid, ...cellColumnRow(grid, index)))) }),
    cellSize: CELL_SIZE,
    legCount: legs.length,
    lapLengthChord: legs.reduce((sum, leg) => sum + pathLength(grid, leg, CHORD_STEP_CELLS), 0),
    lapLengthCellSteps: legs.reduce((sum, leg) => sum + pathLength(grid, leg, 1), 0),
    roadWidth: {
      p10: 2 * percentile(halfWidths, 0.1),
      median: 2 * percentile(halfWidths, 0.5),
      p90: 2 * percentile(halfWidths, 0.9),
    },
  };
}
