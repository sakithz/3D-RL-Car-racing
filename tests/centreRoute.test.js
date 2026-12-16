import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { ASSET_PATHS, TRACK } from '../src/config.js';
import { distanceToEmpty } from '../tools/lib/distanceTransform.js';
import { routeAlongCentre, snapToNearestRoad } from '../tools/lib/centreRoute.js';
import { LAP_WAYPOINTS } from '../tools/lib/lapWaypoints.js';
import { createRasterGrid, planBounds, rasterizeTriangle, worldToCell } from '../tools/lib/rasterGrid.js';
import { worldTriangles } from '../tools/lib/worldTriangles.js';

test('a long leg on a fine grid settles each cell instead of re-queueing it forever', async () => {
  const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(ASSET_PATHS.processedCollision);
  const triangles = document.getRoot().listNodes()
    .filter((node) => node.getMesh() && node.getName().startsWith('road/'))
    .flatMap((node) => worldTriangles(node));
  const cellSize = 0.75;
  const grid = createRasterGrid(planBounds(triangles), cellSize);
  for (const triangle of triangles) rasterizeTriangle(grid, triangle);
  const roadCells = grid.cells.reduce((sum, cell) => sum + cell, 0);
  const edgeDistance = distanceToEmpty(grid.cells, grid.columns, grid.rows);
  let reads = 0;
  const counted = new Proxy(edgeDistance, {
    get(target, key) {
      // A correct search reads each road cell at most once per neighbour.
      if (++reads > 9 * roadCells) throw new Error('search is re-expanding settled cells');
      return target[key];
    },
  });
  const [start, goal] = LAP_WAYPOINTS.slice(0, 2).map((point) =>
    snapToNearestRoad(grid, ...worldToCell(grid, ...point.map((v) => v * TRACK.metresPerSourceUnit)), 54));
  assert.ok(routeAlongCentre(grid, counted, start, goal, 5 / cellSize).length > 100);
});
