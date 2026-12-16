/** Binary min-heap keyed by priority, storing integer cell indices. */
class CellHeap {
  constructor() {
    this.items = [];
    this.priorities = [];
  }

  get size() {
    return this.items.length;
  }

  push(item, priority) {
    const { items, priorities } = this;
    let child = items.length;
    items.push(item);
    priorities.push(priority);
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (priorities[parent] <= priority) break;
      items[child] = items[parent];
      priorities[child] = priorities[parent];
      child = parent;
    }
    items[child] = item;
    priorities[child] = priority;
  }

  pop() {
    const { items, priorities } = this;
    const top = items[0];
    const lastItem = items.pop();
    const lastPriority = priorities.pop();
    if (items.length > 0) {
      let parent = 0;
      for (;;) {
        let child = parent * 2 + 1;
        if (child >= items.length) break;
        if (child + 1 < items.length && priorities[child + 1] < priorities[child]) child++;
        if (priorities[child] >= lastPriority) break;
        items[parent] = items[child];
        priorities[parent] = priorities[child];
        parent = child;
      }
      items[parent] = lastItem;
      priorities[parent] = lastPriority;
    }
    return top;
  }
}

const STEPS = [
  [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1],
];

/**
 * Finds the path from one cell to another that stays near the middle of the
 * road. Cost per step grows as the distance to the road edge shrinks.
 * @param {{ columns: number, rows: number, cells: Uint8Array }} grid
 * @param {Float32Array} edgeDistance distance to the road edge, in cells
 * @param {number} reference edge distance (cells) at which a step costs its plain length
 * @returns {number[] | null} cell indices from start to goal, or null if unreachable
 */
export function routeAlongCentre(grid, edgeDistance, start, goal, reference) {
  const { columns, rows, cells } = grid;
  // Double precision: a cost that rounded up when stored would look improvable again and be re-queued forever.
  const cost = new Float64Array(columns * rows).fill(Infinity);
  const cameFrom = new Int32Array(columns * rows).fill(-1);
  const heap = new CellHeap();
  cost[start] = 0;
  heap.push(start, 0);

  while (heap.size > 0) {
    const current = heap.pop();
    if (current === goal) break;
    const currentColumn = current % columns;
    const currentRow = (current - currentColumn) / columns;
    for (const [dx, dz] of STEPS) {
      const column = currentColumn + dx;
      const row = currentRow + dz;
      if (column < 0 || row < 0 || column >= columns || row >= rows) continue;
      const next = row * columns + column;
      if (!cells[next]) continue;
      const stepLength = dx !== 0 && dz !== 0 ? Math.SQRT2 : 1;
      const centring = reference / Math.max(edgeDistance[next], 0.5);
      const nextCost = cost[current] + stepLength * centring * centring;
      if (nextCost < cost[next]) {
        cost[next] = nextCost;
        cameFrom[next] = current;
        heap.push(next, nextCost);
      }
    }
  }

  if (cameFrom[goal] === -1 && start !== goal) return null;
  const path = [];
  for (let cell = goal; cell !== -1; cell = cameFrom[cell]) path.push(cell);
  return path.reverse();
}

/** Cell with the largest edge distance within `radius` cells of the given cell. */
export function snapToRidge(grid, edgeDistance, column, row, radius) {
  let best = -1;
  let bestDistance = -1;
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const c = Math.round(column) + dx;
      const r = Math.round(row) + dz;
      if (c < 0 || r < 0 || c >= grid.columns || r >= grid.rows) continue;
      const index = r * grid.columns + c;
      if (grid.cells[index] && edgeDistance[index] > bestDistance) {
        bestDistance = edgeDistance[index];
        best = index;
      }
    }
  }
  return best;
}

/** Road cell closest to the given cell position, searching outwards up to `radius` cells. */
export function snapToNearestRoad(grid, column, row, radius) {
  let best = -1;
  let bestDistance = Infinity;
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const c = Math.round(column) + dx;
      const r = Math.round(row) + dz;
      if (c < 0 || r < 0 || c >= grid.columns || r >= grid.rows) continue;
      const index = r * grid.columns + c;
      const distance = dx * dx + dz * dz;
      if (grid.cells[index] && distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
  }
  return best;
}
