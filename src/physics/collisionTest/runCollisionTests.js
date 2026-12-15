import { PHYSICS } from '../../config.js';
import { SHAPE, runDropTest } from './dropTest.js';
import { selectDropPoints } from './dropPoints.js';
import { OUTCOME, runFastObjectTest } from './fastObjectTest.js';
import { selectJoins } from './joins.js';
import { FAST_TEST } from './testSettings.js';
import { collectTriangles, createSurfaceIndex } from './surfaceQuery.js';
import { createTrackWorld } from './trackWorld.js';

/** The ways the fast-object test is run, to see whether CCD or a finer step changes the result. */
export const FAST_CONFIGURATIONS = Object.freeze([
  { name: 'default step, no CCD', ccd: false, timeStepSeconds: PHYSICS.timeStepSeconds },
  { name: 'default step, CCD', ccd: true, timeStepSeconds: PHYSICS.timeStepSeconds },
  { name: 'finer step, no CCD', ccd: false, timeStepSeconds: PHYSICS.timeStepSeconds / FAST_TEST.fineTimeStepDivisor },
]);

function inFreshWorld(R, scene, options, run) {
  const world = createTrackWorld(R, scene, options);
  try {
    return run(world);
  } finally {
    world.free();
  }
}

const countOf = (rows, outcome) => rows.filter((row) => row.outcome === outcome).length;

/**
 * Runs the drop test and the fast-object test on the loaded collision scene.
 *
 * @param {object} R initialised Rapier module (await R.init() first)
 * @param {import('three').Object3D} scene the loaded track-collision.glb
 */
export function runCollisionTests(R, scene) {
  const triangles = collectTriangles(scene);
  const surface = createSurfaceIndex(triangles);
  const points = selectDropPoints(triangles);
  const joins = selectJoins(triangles, surface);

  const drops = [SHAPE.BALL, SHAPE.BOX].flatMap((shape) =>
    inFreshWorld(R, scene, {}, (world) => runDropTest(R, world, surface, points, shape)),
  );

  const fast = FAST_CONFIGURATIONS.map((configuration) => {
    const rows = inFreshWorld(R, scene, { timeStepSeconds: configuration.timeStepSeconds }, (world) =>
      runFastObjectTest(R, world, surface, joins, configuration),
    );
    return {
      configuration,
      rows,
      passed: countOf(rows, OUTCOME.PASSED),
      tunnelled: countOf(rows, OUTCOME.TUNNELLED),
      struckStep: countOf(rows, OUTCOME.STRUCK_STEP),
      didNotFinish: countOf(rows, OUTCOME.DID_NOT_FINISH),
    };
  });

  return {
    points,
    joins,
    drops,
    dropsPassed: drops.filter((row) => row.pass).length,
    fast,
  };
}
