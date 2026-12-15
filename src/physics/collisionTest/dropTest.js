import { PHYSICS } from '../../config.js';
import { DROP_TEST } from './testSettings.js';

export const SHAPE = Object.freeze({ BALL: 'ball', BOX: 'box' });

function createBody(R, world, shape, point) {
  const y = point.y + DROP_TEST.dropHeight;
  const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(point.x, y, point.z));
  if (shape === SHAPE.BALL) {
    body.setAngularDamping(DROP_TEST.ball.angularDamping);
    world.createCollider(R.ColliderDesc.ball(DROP_TEST.ball.radius).setFriction(DROP_TEST.friction).setRestitution(0), body);
  } else {
    const half = DROP_TEST.box.halfExtent;
    world.createCollider(R.ColliderDesc.cuboid(half, half, half).setFriction(DROP_TEST.friction).setRestitution(0), body);
  }
  return body;
}

function verdict({ fellThrough, onRoad, finalSpeed, drift }) {
  if (fellThrough) return 'fell through';
  if (!onRoad) return 'left the road';
  if (finalSpeed > DROP_TEST.restSpeed) return 'still moving';
  if (drift > DROP_TEST.maxDrift) return 'drifted too far';
  return null;
}

/**
 * Drops one object of the given shape at every point and watches it for a few seconds.
 * All objects fall in the same world; the points are far enough apart not to touch.
 *
 * @param {object} R initialised Rapier module
 * @param {object} world from createTrackWorld
 * @param {{ surfaceAt: Function }} surface from createSurfaceIndex, the independent record of the road
 * @param {{ name: string, x: number, y: number, z: number, group: string }[]} points
 * @param {string} shape SHAPE.BALL or SHAPE.BOX
 */
export function runDropTest(R, world, surface, points, shape) {
  const bodies = points.map((point) => createBody(R, world, shape, point));
  const lowestClearance = points.map(() => Infinity);
  const steps = Math.round(DROP_TEST.durationSeconds / world.timestep);

  for (let step = 0; step < steps; step++) {
    world.step();
    bodies.forEach((body, index) => {
      const { x, y, z } = body.translation();
      const road = surface.surfaceAt(x, z);
      if (road) lowestClearance[index] = Math.min(lowestClearance[index], y - road.height);
    });
  }

  return points.map((point, index) => {
    const { x, y, z } = bodies[index].translation();
    const velocity = bodies[index].linvel();
    const road = surface.surfaceAt(x, z);
    const row = {
      point: point.name,
      group: point.group,
      shape,
      drift: Math.hypot(x - point.x, z - point.z),
      finalSpeed: Math.hypot(velocity.x, velocity.y, velocity.z),
      finalClearance: road ? y - road.height : null,
      lowestClearance: lowestClearance[index],
      onRoad: road !== null,
      fellThrough: lowestClearance[index] < -DROP_TEST.penetrationTolerance,
    };
    const failure = verdict(row);
    return { ...row, pass: failure === null, reason: failure ?? 'ok' };
  });
}
