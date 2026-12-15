import { COLLISION_GROUP, OFFROAD_SURFACE } from '../../track/collisionGroups.js';
import { OFFROAD_TEST } from './testSettings.js';

const centreOf = ({ a, b, c }) => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
const planDistance = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);

/** Off-road triangles of one surface, in a fixed order (by x, then z), so the picks are repeatable. */
function offroadOf(triangles, surface) {
  return triangles
    .filter((triangle) => triangle.group === COLLISION_GROUP.OFFROAD && triangle.surface === surface)
    .sort((p, q) => centreOf(p)[0] - centreOf(q)[0] || centreOf(p)[2] - centreOf(q)[2]);
}

/** Picks up to `count` centres, at least `spacing` metres apart. */
function spread(triangles, count, spacing) {
  const picked = [];
  for (const triangle of triangles) {
    const centre = centreOf(triangle);
    if (picked.every((other) => planDistance(other, centre) >= spacing)) picked.push(centre);
    if (picked.length === count) break;
  }
  return picked;
}

/**
 * Drop points on grass and gravel (run-off is gravel), away from the road: the test that
 * nothing falls through off-road ground. Every point is the centre of an off-road triangle.
 * @returns {{ name: string, x: number, y: number, z: number, group: string }[]}
 */
export function selectOffroadDropPoints(triangles) {
  const surfaces = [OFFROAD_SURFACE.GRASS, OFFROAD_SURFACE.GRAVEL];
  return surfaces.flatMap((surface) =>
    spread(offroadOf(triangles, surface), OFFROAD_TEST.dropsPerSurface, OFFROAD_TEST.minSpacing).map(([x, y, z], index) => ({
      name: `offroad ${surface} ${index + 1}`,
      x,
      y,
      z,
      group: `${COLLISION_GROUP.OFFROAD}/${surface}`,
    })),
  );
}

/**
 * Fast runs over off-road ground: flat stretches of grass, so the run-up and run-out stay on the
 * same ground and a hit is the object's own fault, not a step in the terrain.
 * @param {{ surfaceAt: (x: number, z: number) => { height: number } | null }} surface ground heights
 * @returns {{ x: number, z: number, direction: number[] }[]}
 */
export function selectOffroadRuns(triangles, surface) {
  const reach = OFFROAD_TEST.runHalfLength;
  const runs = [];
  for (const triangle of offroadOf(triangles, OFFROAD_SURFACE.GRASS)) {
    const [x, , z] = centreOf(triangle);
    for (const direction of [[1, 0], [0, 1]]) {
      const before = surface.surfaceAt(x - direction[0] * reach, z - direction[1] * reach);
      const after = surface.surfaceAt(x + direction[0] * reach, z + direction[1] * reach);
      if (!before || !after) continue;
      if (Math.abs(before.height - after.height) > OFFROAD_TEST.maxRunRise) continue;
      if (runs.every((run) => planDistance([run.x, 0, run.z], [x, 0, z]) >= OFFROAD_TEST.minSpacing)) {
        runs.push({ x, z, direction });
      }
      break;
    }
    if (runs.length === OFFROAD_TEST.runCount) break;
  }
  return runs;
}
